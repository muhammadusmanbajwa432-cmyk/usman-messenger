"""Initial static UI data for Usman Messenger Jinja2 templates."""

INITIAL_CHANNELS = [
    {
        "id": "ch-nust",
        "name": "NUST Tech Society",
        "handle": "@nust.tech",
        "followers": "18.4K followers",
        "verified": True,
        "followed": True,
        "latestPost": "Open-Source Hackathon registration opens tomorrow at 9:00 AM.",
        "latestTime": "10:05 AM",
        "initials": "NT",
        "accentColor": "#101114",
    },
    {
        "id": "ch-chaaye",
        "name": "Chaaye & Co. Journal",
        "handle": "@chaaye.journal",
        "followers": "9.2K followers",
        "verified": True,
        "followed": True,
        "latestPost": "Winter single-origin roast batches are now brewing at F-6 Markaz.",
        "latestTime": "Yesterday",
        "initials": "CJ",
        "accentColor": "#C6A66B",
    },
    {
        "id": "ch-pakistan-dev",
        "name": "Pakistan Systems Guild",
        "handle": "@pk.systems",
        "followers": "31.7K followers",
        "verified": True,
        "followed": False,
        "latestPost": "Benchmark notes: zero-copy serialization for mobile chat sync.",
        "latestTime": "Tue",
        "initials": "PS",
        "accentColor": "#101114",
    },
]

INITIAL_COMMUNITIES = [
    {
        "id": "comm-nust",
        "name": "NUST Islamabad Hub",
        "description": "Campus announcements, department study groups, and weekend meetups.",
        "memberCount": 642,
        "initials": "NH",
        "groups": [
            {
                "id": "cg-nust-ann",
                "name": "Announcements",
                "lastMessage": "Library hours extended until 11 PM during finals week.",
                "timestamp": "10:30 AM",
                "unreadCount": 1,
                "isAnnouncement": True,
            },
            {
                "id": "cg-nust-cafes",
                "name": "C1 & Concordia Hangouts",
                "lastMessage": "Weekend design & systems meetup at Concordia 1.",
                "timestamp": "Yesterday",
                "unreadCount": 0,
                "isAnnouncement": False,
            },
        ],
    },
    {
        "id": "comm-builders",
        "name": "Islamabad Product Builders",
        "description": "Founders, engineers, and designers shipping tools across Pakistan.",
        "memberCount": 318,
        "initials": "PB",
        "groups": [
            {
                "id": "cg-pb-ann",
                "name": "Announcements",
                "lastMessage": "Demo night submissions close Sunday midnight.",
                "timestamp": "Mon",
                "unreadCount": 0,
                "isAnnouncement": True,
            },
            {
                "id": "cg-pb-critique",
                "name": "Design & UX Critique",
                "lastMessage": "Shared Material-inspired color token sheets.",
                "timestamp": "Sun",
                "unreadCount": 3,
                "isAnnouncement": False,
            },
        ],
    },
]

INITIAL_STATUS_UPDATES = [
    {
        "id": "st-1",
        "name": "Usman Messenger Official",
        "initials": "UM",
        "time": "Today, 9:40 AM",
        "caption": "End-to-end encrypted messaging, voice & video calls — now powered by Python.",
        "variant": "lahore-sunset",
        "viewed": False,
    },
    {
        "id": "st-2",
        "name": "NUST Tech Society",
        "initials": "NT",
        "time": "Today, 8:15 AM",
        "caption": "Hackathon registration desk is open at SEECS Atrium!",
        "variant": "campus-library",
        "viewed": True,
    },
]

QUICK_REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏", "🔥", "🎉"]

EMOJI_CATEGORIES = [
    {
        "id": "smileys",
        "label": "Smileys",
        "icon": "😀",
        "emojis": [
            "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "😊", "😇",
            "🙂", "🙃", "😉", "😌", "😍", "🥰", "😘", "😗", "😙", "😚",
            "😋", "😛", "😜", "🤪", "😝", "🤑", "🤗", "🤭", "🤫", "🤔",
            "🤐", "🤨", "😐", "😑", "😶", "😏", "😒", "🙄", "😬", "😮‍💨",
            "😔", "😪", "🤤", "😴", "😷", "🤒", "🤕", "🤢", "🤧", "🥵",
            "🥶", "🥴", "😵", "🤯", "🤠", "🥳", "🥸", "😎", "🤓", "🧐",
            "😕", "😟", "🙁", "☹️", "😮", "😯", "😲", "😳", "🥺", "😢",
            "😭", "😱", "😖", "😣", "😞", "😓", "😩", "😫", "🥱", "😤",
            "😡", "😠", "🤬", "😈", "👿", "💀", "🤡", "👻", "🤖", "👽",
        ],
    },
    {
        "id": "gestures",
        "label": "Gestures",
        "icon": "👋",
        "emojis": [
            "👋", "🤚", "🖐️", "✋", "🖖", "👌", "🤌", "🤏", "✌️", "🤞",
            "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝️", "👍", "👎",
            "✊", "👊", "🤛", "🤜", "👏", "🙌", "👐", "🤲", "🤝", "🙏",
            "✍️", "💅", "🤳", "💪", "🫶", "👀", "👁️", "🧠", "🫂", "💃",
        ],
    },
    {
        "id": "hearts",
        "label": "Hearts & Vibe",
        "icon": "❤️",
        "emojis": [
            "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔",
            "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝", "❤️‍🔥", "❤️‍🩹",
            "✨", "⭐", "🌟", "💫", "🔥", "💯", "✅", "❌", "⚡", "💥",
            "💢", "💬", "💭", "🗯️", "💤", "🔰", "♾️", "🏆", "🥇", "💎",
        ],
    },
    {
        "id": "celebration",
        "label": "Objects",
        "icon": "🎉",
        "emojis": [
            "🎉", "🎊", "🎈", "🎁", "🎀", "🎯", "🎮", "🎲", "🎵", "🎶",
            "🎤", "🎧", "📸", "📹", "🎬", "🎨", "📚", "📝", "📎", "📁",
            "💻", "📱", "⌚", "🚀", "🛸", "✈️", "🚗", "🏡", "🕌", "💡",
            "🔔", "📣", "📅", "⏰", "⏳", "📌", "🔒", "🔑", "🛡️", "⚙️",
        ],
    },
    {
        "id": "food",
        "label": "Food & Nature",
        "icon": "☕",
        "emojis": [
            "☕", "🍵", "🧋", "🧃", "🥤", "🍕", "🍔", "🍟", "🌮", "🌯",
            "🥙", "🍗", "🍛", "🍜", "🍣", "🍰", "🎂", "🧁", "🍪", "🍩",
            "🍫", "🍓", "🥭", "🍉", "🍒", "🍇", "🌙", "☀️", "🌤️", "🌧️",
            "🌈", "❄️", "🌊", "🌸", "🌹", "🌻", "🌿", "🌴", "🌍", "🏔️",
        ],
    },
]
