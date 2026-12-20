import json
import random
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import pytest
from websockets.sync.client import connect

PASSWORD = "secret-pass-1"


def request(base, method, path, token=None, body=None):
    headers = {"X-Requested-With": "UsmanMessenger", "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            raw, status = response.read(), response.status
    except urllib.error.HTTPError as error:
        raw, status = error.read(), error.code
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, raw.decode()


def new_account(name="Test User"):
    number = random.randrange(10**9, 10**10)
    return {"displayName": name, "phone": f"+92{number}", "username": f"user{number}", "password": PASSWORD}


def register(base, name="Test User"):
    status, data = request(base, "POST", "/api/auth/register", body=new_account(name))
    assert status == 201, data
    return data["user"], data["token"]


@contextmanager
def open_socket(base, token):
    with connect(base.replace("http", "ws") + "/ws") as ws:
        ws.send(json.dumps({"type": "auth", "token": token}))
        wait_for(ws, "auth:ok")
        yield ws


def wait_for(ws, kind, timeout=10):
    deadline = time.time() + timeout
    while (left := deadline - time.time()) > 0:
        event = json.loads(ws.recv(timeout=left))
        if event["type"] == kind:
            return event
    raise AssertionError(f"No {kind} event")


@pytest.fixture
def chat(servers):
    """Two users on different instances with an open conversation."""
    a, b = servers
    (alice, alice_token), (bob, bob_token) = register(a, "Alice"), register(b, "Bob")
    status, data = request(a, "POST", "/api/conversations", alice_token, {"recipientUserId": bob["id"]})
    assert status == 201, data
    return {"a": a, "b": b, "alice": alice, "bob": bob, "alice_token": alice_token,
            "bob_token": bob_token, "id": data["conversation"]["id"]}


def test_account_created_on_one_instance_works_on_the_other(servers):
    a, b = servers
    account = new_account()
    status, data = request(a, "POST", "/api/auth/register", body=account)
    assert status == 201
    assert request(b, "GET", "/api/auth/session", data["token"])[0] == 200
    status, login = request(b, "POST", "/api/auth/login",
                            body={"identifier": account["username"], "password": PASSWORD})
    assert status == 200 and login["user"]["id"] == data["user"]["id"]
    assert request(b, "POST", "/api/auth/login", body={"identifier": account["phone"], "password": PASSWORD})[0] == 200
    assert request(b, "POST", "/api/auth/login", body={"identifier": account["username"], "password": "wrong"})[0] == 401
    assert request(a, "POST", "/api/auth/logout", login["token"])[0] == 200
    assert request(b, "GET", "/api/auth/session", login["token"])[0] == 401


def test_simultaneous_duplicate_signups_create_one_account(servers):
    account = new_account()
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(
            lambda i: request(servers[i % 2], "POST", "/api/auth/register", body=account)[0], range(6)))
    assert sorted(results) == [201] + [409] * 5


def test_simultaneous_first_messages_share_one_conversation(servers):
    (alice, alice_token), (bob, bob_token) = register(servers[0]), register(servers[1])
    sides = [(servers[0], alice_token, bob["id"]), (servers[1], bob_token, alice["id"])] * 3
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(lambda s: request(
            s[0], "POST", "/api/conversations", s[1], {"recipientUserId": s[2]}), sides))
    assert {status for status, _ in results} == {201}
    assert len({data["conversation"]["id"] for _, data in results}) == 1


def test_messages_arrive_live_in_both_directions(chat):
    path = f"/api/conversations/{chat['id']}/messages"
    with open_socket(chat["a"], chat["alice_token"]) as alice_ws, open_socket(chat["b"], chat["bob_token"]) as bob_ws:
        status, sent = request(chat["a"], "POST", path, chat["alice_token"], {"text": "Salam 100% ready?"})
        assert status == 201
        event = wait_for(bob_ws, "message:new")
        assert event["messageId"] == sent["message"]["id"]
        assert event["conversation"]["messages"][-1]["text"] == "Salam 100% ready?"

        bob_ws.send(json.dumps({"type": "message:ack", "messageId": event["messageId"]}))
        update = wait_for(alice_ws, "conversation:updated")
        assert update["conversation"]["messages"][-1]["status"] == "delivered"

        request(chat["b"], "POST", f"/api/conversations/{chat['id']}/read", chat["bob_token"])
        assert wait_for(alice_ws, "conversation:updated")["conversation"]["messages"][-1]["status"] == "read"

        request(chat["b"], "POST", path, chat["bob_token"], {"text": "Yes"})
        assert wait_for(alice_ws, "message:new")["conversation"]["messages"][-1]["text"] == "Yes"


def test_messages_sent_while_offline_are_loaded_later(chat):
    for text in ("one", "two"):
        request(chat["a"], "POST", f"/api/conversations/{chat['id']}/messages", chat["alice_token"], {"text": text})
    _, data = request(chat["b"], "GET", "/api/bootstrap", chat["bob_token"])
    conversation = data["conversations"][0]
    assert [m["text"] for m in conversation["messages"]] == ["one", "two"]
    assert conversation["unreadCount"] == 2


def test_online_status_crosses_instances_and_survives_a_quick_reconnect(chat):
    def bob_is_online():
        _, data = request(chat["a"], "GET", "/api/conversations", chat["alice_token"])
        return data["conversations"][0]["isOnline"]

    with open_socket(chat["a"], chat["alice_token"]) as alice_ws:
        with open_socket(chat["b"], chat["bob_token"]):
            assert wait_for(alice_ws, "user:presence")["isOnline"] is True
            assert bob_is_online()
        with open_socket(chat["b"], chat["bob_token"]):
            time.sleep(9)
            assert bob_is_online()
        offline = wait_for(alice_ws, "user:presence", timeout=15)
        while offline["isOnline"]:
            offline = wait_for(alice_ws, "user:presence", timeout=15)
        assert not bob_is_online()


def test_call_signalling_crosses_instances(chat):
    with open_socket(chat["a"], chat["alice_token"]) as alice_ws, open_socket(chat["b"], chat["bob_token"]) as bob_ws:
        alice_ws.send(json.dumps({"type": "call:initiate", "targetUserId": chat["bob"]["id"],
                                  "callType": "audio", "conversationId": chat["id"]}))
        call_id = wait_for(bob_ws, "call:incoming")["callId"]
        assert wait_for(alice_ws, "call:ringing")["recipientOnline"] is True
        bob_ws.send(json.dumps({"type": "call:accept", "callId": call_id}))
        wait_for(alice_ws, "call:accepted")
        alice_ws.send(json.dumps({"type": "webrtc:offer", "callId": call_id, "sdp": {"type": "offer", "sdp": "x"}}))
        assert wait_for(bob_ws, "webrtc:offer")["sdp"]["sdp"] == "x"
        alice_ws.send(json.dumps({"type": "call:end", "callId": call_id}))
        assert wait_for(bob_ws, "call:ended")["callId"] == call_id


def test_contacts_groups_reactions_and_settings(chat):
    a, b, alice, bob = chat["a"], chat["b"], chat["alice_token"], chat["bob_token"]
    status, data = request(a, "POST", "/api/contacts", alice, {"name": "Bobby", "phone": chat["bob"]["phone"]})
    assert status == 201 and data["contact"]["isRegistered"]
    contact = f"/api/contacts/{data['contact']['id']}"
    assert request(b, "GET", "/api/contacts?q=bob", alice)[1]["contacts"][0]["name"] == "Bobby"
    assert request(b, "PATCH", contact, alice, {"name": "Robert", "phone": chat["bob"]["phone"]})[0] == 200
    assert request(a, "DELETE", contact, alice)[0] == 200

    status, data = request(a, "POST", "/api/contacts", alice, {"name": "Guest", "phone": new_account()["phone"]})
    status, invite = request(a, "POST", f"/api/contacts/{data['contact']['id']}/invite", alice)
    assert status == 201
    assert request(b, "GET", f"/api/invites/{invite['inviteCode']}")[1]["inviterName"] == "Alice"

    status, group = request(a, "POST", "/api/conversations", alice,
                            {"isGroup": True, "name": "Team", "memberIds": [chat["bob"]["id"]]})
    assert status == 201
    group_path = f"/api/conversations/{group['conversation']['id']}"
    _, sent = request(a, "POST", group_path + "/messages", alice, {"text": "hi", "replyTo": {"id": "x"}})
    message = f"/api/messages/{sent['message']['id']}"
    assert request(b, "POST", message + "/react", bob, {"emoji": "👍"})[1]["conversation"]["messages"][0]["reactions"] == ["👍"]
    assert request(b, "POST", message + "/star", bob)[1]["conversation"]["messages"][0]["starred"] is True
    assert request(b, "PATCH", group_path, bob, {"isPinned": True})[1]["conversation"]["isPinned"] is True
    assert request(b, "POST", group_path + "/unread", bob)[1]["conversation"]["unreadCount"] == 1
    assert request(b, "POST", "/api/conversations/mark-all-read", bob)[0] == 200

    assert request(a, "PATCH", "/api/settings", alice, {"displayName": "Alice K", "isDarkMode": True})[1]["isDarkMode"] is True
    status, data = request(a, "PATCH", "/api/account/username", alice,
                           {"password": PASSWORD, "newUsername": new_account()["username"]})
    assert status == 200 and data["unchanged"] is False
    assert request(b, "GET", "/api/calls", alice)[0] == 200
    assert request(b, "DELETE", "/api/calls", alice)[0] == 200
    assert request(b, "GET", "/api/users/search?q=Alice%20K", bob)[1]["users"]


def test_strangers_cannot_read_or_post(chat):
    _, token = register(chat["a"], "Mallory")
    path = f"/api/conversations/{chat['id']}"
    assert request(chat["b"], "POST", path + "/messages", token, {"text": "hi"})[0] == 404
    assert request(chat["b"], "POST", path + "/read", token)[0] == 404
    assert request(chat["b"], "GET", "/api/conversations")[0] == 401


def test_display_name_cannot_break_out_of_the_page_script(servers):
    _, token = register(servers[0], "</script><script>x()")
    status, html = request(servers[1], "GET", "/", token)
    assert status == 200
    assert "</script><script>x()" not in html


def test_simultaneous_messages_are_all_kept_in_the_same_order_for_both(chat):
    path = f"/api/conversations/{chat['id']}/messages"
    senders = [(chat["a"], chat["alice_token"]), (chat["b"], chat["bob_token"])] * 5
    with ThreadPoolExecutor(10) as pool:
        statuses = list(pool.map(lambda s: request(s[0], "POST", path, s[1], {"text": "x"})[0], senders))
    assert statuses == [201] * 10
    orders = [[m["id"] for m in request(base, "GET", "/api/conversations", token)[1]["conversations"][0]["messages"]]
              for base, token in senders[:2]]
    assert len(orders[0]) == 10 and orders[0] == orders[1]


def test_connected_call_survives_both_people_reconnecting(chat):
    with open_socket(chat["a"], chat["alice_token"]) as alice_ws, open_socket(chat["b"], chat["bob_token"]) as bob_ws:
        alice_ws.send(json.dumps({"type": "call:initiate", "targetUserId": chat["bob"]["id"], "callType": "audio"}))
        call_id = wait_for(bob_ws, "call:incoming")["callId"]
        bob_ws.send(json.dumps({"type": "call:accept", "callId": call_id}))
        wait_for(alice_ws, "call:accepted")
    with open_socket(chat["a"], chat["alice_token"]) as alice_ws:
        time.sleep(2)
        with open_socket(chat["b"], chat["bob_token"]) as bob_ws:
            time.sleep(8)
            alice_ws.send(json.dumps({"type": "call:end", "callId": call_id}))
            assert wait_for(bob_ws, "call:ended")["reason"] == "ended"
