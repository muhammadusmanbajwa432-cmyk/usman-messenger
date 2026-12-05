import {
  ChannelItem,
  CommunityItem,
  UserSettings,
} from '../types';

export const INITIAL_USER_SETTINGS: UserSettings = {
  displayName: 'Usman Messenger User',
  username: '@usman.user',
  about: 'Hey there! I am using Usman Messenger.',
  phone: '',
  readReceipts: true,
  lastSeenVisibility: 'Everyone',
  disappearingTimer: 'Off',
  messageTones: true,
  groupNotifications: true,
  showPreviews: true,
  cacheSizeMb: 24,
};

export const INITIAL_CHANNELS: ChannelItem[] = [
  {
    id: 'ch-nust',
    name: 'NUST Tech Society',
    handle: '@nust.tech',
    followers: '18.4K followers',
    verified: true,
    followed: true,
    latestPost: 'Open-Source Hackathon registration opens tomorrow at 9:00 AM.',
    latestTime: '10:05 AM',
    initials: 'NT',
    accentColor: '#101114',
  },
  {
    id: 'ch-chaaye',
    name: 'Chaaye & Co. Journal',
    handle: '@chaaye.journal',
    followers: '9.2K followers',
    verified: true,
    followed: true,
    latestPost: 'Winter single-origin roast batches are now brewing at F-6 Markaz.',
    latestTime: 'Yesterday',
    initials: 'CJ',
    accentColor: '#C6A66B',
  },
  {
    id: 'ch-pakistan-dev',
    name: 'Pakistan Systems Guild',
    handle: '@pk.systems',
    followers: '31.7K followers',
    verified: true,
    followed: false,
    latestPost: 'Benchmark notes: zero-copy serialization for mobile chat sync.',
    latestTime: 'Tue',
    initials: 'PS',
    accentColor: '#101114',
  },
];

export const INITIAL_COMMUNITIES: CommunityItem[] = [
  {
    id: 'comm-nust',
    name: 'NUST Islamabad Hub',
    description: 'Campus announcements, department study groups, and weekend meetups.',
    memberCount: 642,
    initials: 'NH',
    groups: [
      {
        id: 'cg-nust-ann',
        name: 'Announcements',
        lastMessage: 'Library hours extended until 11 PM during finals week.',
        timestamp: '10:30 AM',
        unreadCount: 1,
        isAnnouncement: true,
      },
      {
        id: 'cg-nust-cafes',
        name: 'C1 & Concordia Hangouts',
        lastMessage: 'Weekend design & systems meetup at Concordia 1.',
        timestamp: 'Yesterday',
        unreadCount: 0,
      },
    ],
  },
  {
    id: 'comm-builders',
    name: 'Islamabad Product Builders',
    description: 'Founders, engineers, and designers shipping tools across Pakistan.',
    memberCount: 318,
    initials: 'PB',
    groups: [
      {
        id: 'cg-pb-ann',
        name: 'Announcements',
        lastMessage: 'Demo night submissions close Sunday midnight.',
        timestamp: 'Mon',
        unreadCount: 0,
        isAnnouncement: true,
      },
      {
        id: 'cg-pb-critique',
        name: 'Design & UX Critique',
        lastMessage: 'Shared Material-inspired color token sheets.',
        timestamp: 'Sun',
        unreadCount: 3,
      },
    ],
  },
];
