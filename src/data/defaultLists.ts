import { GroupMember, MapListSource } from '../types/trip';

export const TAKEOUT_STARRED_ASSET_URL = '';

export const DEFAULT_SHARED_LISTS: MapListSource[] = [];

export const DEFAULT_TRAVEL_GROUP: GroupMember[] = [
  {
    id: 'traveler-primary',
    name: 'Io (Organizzatore)',
    avatarColor: '#2563EB',
    role: 'Leader',
    pace: 'moderate',
    budget: '$$',
    dietary: ['None'],
    interests: ['Sightseeing', 'Food & Drink', 'Culture & Museum', 'Nature & Outdoors'],
    mustSeePlaceIds: [],
  },
];
