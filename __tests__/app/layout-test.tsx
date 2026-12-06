import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { useRegisterPipAction } from '@/components/nav/pip-action';
import { TRIP_ID } from '../../test-utils/fixtures';
import { channels, queriesFor, queueResult } from '../../test-utils/supabase-mock';

let mockAuth: { session: unknown; loading: boolean } = { session: null, loading: false };
jest.mock('@/lib/auth', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => mockAuth,
}));

let mockFontsLoaded = true;
jest.mock('@expo-google-fonts/bricolage-grotesque', () => ({
  BricolageGrotesque_600SemiBold: 1,
  BricolageGrotesque_700Bold: 2,
  BricolageGrotesque_800ExtraBold: 3,
  useFonts: () => [mockFontsLoaded],
}));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));

const RootLayout = require('@/app/_layout').default;
const AppLayout = require('@/app/(app)/_layout').default;
const HomeTabsLayout = require('@/app/(app)/(home)/_layout').default;
const TripLayout = require('@/app/(app)/trip/[id]/_layout').default;
const TripTabsLayout = require('@/app/(app)/trip/[id]/(tabs)/_layout').default;

const askPip = jest.fn();
function VoteStub() {
  useRegisterPipAction('Suggest a place', askPip);
  return <Text>Vote screen</Text>;
}

const routes = {
  _layout: RootLayout,
  '(app)/_layout': AppLayout,
  '(app)/(home)/_layout': HomeTabsLayout,
  '(app)/(home)/index': () => <Text>Home screen</Text>,
  '(app)/(home)/groups': () => <Text>Groups screen</Text>,
  '(app)/join': () => <Text>Join screen</Text>,
  '(app)/profile': () => <Text>Profile screen</Text>,
  '(app)/new-trip': () => <Text>New trip screen</Text>,
  '(app)/delete-account': () => <Text>Delete account screen</Text>,
  '(app)/trip/[id]/_layout': TripLayout,
  '(app)/trip/[id]/(tabs)/_layout': TripTabsLayout,
  '(app)/trip/[id]/(tabs)/index': () => <Text>Trip screen</Text>,
  '(app)/trip/[id]/(tabs)/vote': VoteStub,
  '(app)/trip/[id]/(tabs)/plan': () => <Text>Plan screen</Text>,
  '(app)/trip/[id]/(tabs)/split': () => <Text>Split screen</Text>,
  '(app)/trip/[id]/(tabs)/photos': () => <Text>Photos screen</Text>,
  '(app)/trip/[id]/days': () => <Text>Days screen</Text>,
  '(app)/trip/[id]/places': () => <Text>Places screen</Text>,
  '(app)/trip/[id]/suggest': () => <Text>Suggest screen</Text>,
  '(app)/trip/[id]/settings': () => <Text>Settings screen</Text>,
  '(app)/trip/[id]/lock': () => <Text>Lock screen</Text>,
  'sign-in': () => <Text>Sign in screen</Text>,
  intro: () => <Text>Intro screen</Text>,
  'invite/[code]': () => <Text>Invite screen</Text>,
  privacy: () => <Text>Privacy screen</Text>,
};

describe('Root layout', () => {
  beforeEach(async () => {
    mockAuth = { session: null, loading: false };
    mockFontsLoaded = true;
    await AsyncStorage.clear();
  });

  it('lets signed-out people open an invite link', async () => {
    await renderRouter(routes, { initialUrl: '/invite/goa2027' });
    expect(screen.getByText('Invite screen')).toBeTruthy();
    expect(screen).toHavePathname('/invite/goa2027');
  });

  it('opens the join sheet with the saved invite once signed in', async () => {
    await AsyncStorage.setItem('huddle.pendingInvite', 'goa2027');
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/' });
    expect(await screen.findByText('Join screen')).toBeTruthy();
    expect(screen).toHavePathnameWithParams('/join?code=goa2027');
    expect(await AsyncStorage.getItem('huddle.pendingInvite')).toBeNull();
  });

  it('stays home after sign-in when there is no saved invite', async () => {
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByText('Home screen')).toBeTruthy();
    expect(screen).toHavePathname('/');
  });

  it('shows the intro the first time someone opens the app signed out', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByText('Intro screen')).toBeTruthy();
    expect(screen).toHavePathname('/intro');
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
  });

  it('keeps signed-in people off the intro, and marks it seen for after they sign out', async () => {
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/intro' });
    expect(screen.queryByText('Intro screen')).toBeNull();
    expect(screen.getByText('Home screen')).toBeTruthy();
    expect(await AsyncStorage.getItem('huddle.introSeen')).toBe('1');
  });

  it('opens an empty join screen after sign-in when the intro asked for it', async () => {
    await AsyncStorage.setItem('huddle.joinAfterSignIn', '1');
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/' });
    expect(await screen.findByText('Join screen')).toBeTruthy();
    expect(screen).toHavePathname('/join');
    expect(await AsyncStorage.getItem('huddle.joinAfterSignIn')).toBeNull();
  });

  it('sends signed-out people to sign in once they have seen the intro', async () => {
    await AsyncStorage.setItem('huddle.introSeen', '1');
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByText('Sign in screen')).toBeTruthy();
    expect(screen).toHavePathname('/sign-in');
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
  });

  it('keeps signed-out people out of trips, even from a link', async () => {
    await AsyncStorage.setItem('huddle.introSeen', '1');
    await renderRouter(routes, { initialUrl: '/trip/abc' });
    expect(screen.queryByText('Trip screen')).toBeNull();
    expect(screen.getByText('Sign in screen')).toBeTruthy();
  });

  it('shows the app when signed in', async () => {
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByText('Home screen')).toBeTruthy();
    expect(screen).toHavePathname('/');
  });

  it('opens deep links when signed in', async () => {
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/join?code=goa2027' });
    expect(screen.getByText('Join screen')).toBeTruthy();
    expect(screen).toHavePathnameWithParams('/join?code=goa2027');
  });

  it('keeps signed-in people off the sign-in screen', async () => {
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    await renderRouter(routes, { initialUrl: '/sign-in' });
    expect(screen.queryByText('Sign in screen')).toBeNull();
  });

  it.each([
    ['the session is loading', { session: null, loading: true }, true],
    ['fonts are loading', { session: null, loading: false }, false],
  ])('keeps the splash screen up while %s', async (_, auth, fonts) => {
    mockAuth = auth;
    mockFontsLoaded = fonts;
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.queryByText('Sign in screen')).toBeNull();
    expect(screen.queryByText('Intro screen')).toBeNull();
    expect(screen.queryByText('Home screen')).toBeNull();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  });
});

describe('Tab bars', () => {
  beforeEach(async () => {
    mockAuth = { session: { user: { id: 'u1' } }, loading: false };
    mockFontsLoaded = true;
    askPip.mockClear();
    await AsyncStorage.clear();
  });

  it('badges the Groups tab with the invites waiting on me', async () => {
    queueResult('group_invites', { count: 2 });
    await renderRouter(routes, { initialUrl: '/' });
    expect(await screen.findByRole('tab', { name: 'Groups, 2 waiting' })).toBeTruthy();
  });

  it("doesn't recount the invites on every navigation", async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await waitFor(() => expect(queriesFor('group_invites')).toHaveLength(1));
    expect(queriesFor('trip_invites')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('tab', { name: 'Groups' }));
    expect(await screen.findByText('Groups screen')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Trips' }));
    expect(queriesFor('group_invites')).toHaveLength(1);
    expect(queriesFor('trip_invites')).toHaveLength(1);
  });

  it('switches between the main tabs and keeps their URLs', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByRole('tab', { name: 'Trips' })).toBeSelected();
    await fireEvent.press(screen.getByRole('tab', { name: 'Groups' }));
    expect(await screen.findByText('Groups screen')).toBeTruthy();
    expect(screen).toHavePathname('/groups');
    expect(screen.getByRole('tab', { name: 'Groups' })).toBeSelected();
  });

  it('has just the Trips and Groups tabs; the profile opens as its own screen', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.queryByRole('tab', { name: 'You' })).toBeNull();
    await renderRouter(routes, { initialUrl: '/profile' });
    expect(await screen.findByText('Profile screen')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Trips' })).toBeNull();
  });

  it('starts a new trip from the Pip button on the main tabs', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(screen.getByRole('button', { name: 'New trip' }));
    expect(await screen.findByText('New trip screen')).toBeTruthy();
    expect(screen).toHavePathname('/new-trip');
  });

  it('tells people what the Pip button does with a bubble and a + badge', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByTestId('pip-hint', { includeHiddenElements: true })).toBeTruthy();
    const lines = ['New trip', 'Plan a new trip?', 'Where to next?', 'Start a trip with your gang', 'Got a trip in mind?', 'Tap me to plan a trip'];
    expect(lines.some((l) => screen.queryByText(l, { includeHiddenElements: true }))).toBe(true);
  });

  it('shows the trip tabs and moves between them', async () => {
    await renderRouter(routes, { initialUrl: '/trip/abc' });
    expect(screen.getByText('Trip screen')).toBeTruthy();
    for (const name of ['Trip', 'Vote', 'Plan', 'Split', 'Photos']) expect(screen.getByRole('tab', { name })).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Plan' }));
    expect(await screen.findByText('Plan screen')).toBeTruthy();
    expect(screen).toHavePathname('/trip/abc/plan');
  });

  it('loads the trip once for the whole trip, and moving between tabs does not reload it', async () => {
    queueResult('trips', { data: { id: TRIP_ID, name: 'Goa', status: 'planning' } });
    await renderRouter(routes, { initialUrl: `/trip/${TRIP_ID}` });
    await waitFor(() => expect(queriesFor('trips')).toHaveLength(1));
    expect(queriesFor('trip_members')).toHaveLength(1);
    // One live subscription for the trip's own tables.
    expect(channels.filter((c) => c.name.startsWith(`trip:${TRIP_ID}`)).length).toBeGreaterThan(0);

    for (const name of ['Plan', 'Split', 'Photos', 'Vote', 'Trip']) {
      await fireEvent.press(screen.getByRole('tab', { name }));
    }
    expect(queriesFor('trips')).toHaveLength(1);
    expect(queriesFor('trip_members')).toHaveLength(1);
  });

  it('keeps the Pip button off the trip tabs', async () => {
    await renderRouter(routes, { initialUrl: '/trip/abc' });
    expect(screen.queryByRole('button', { name: 'Ask Pip' })).toBeNull();
    expect(screen.queryByTestId('pip-hint', { includeHiddenElements: true })).toBeNull();
  });

  it('opens trip sheets over the tabs', async () => {
    await renderRouter(routes, { initialUrl: '/trip/abc/suggest' });
    expect(screen.getByText('Suggest screen')).toBeTruthy();
    expect(screen).toHavePathname('/trip/abc/suggest');
  });
});
