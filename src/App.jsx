import { useState } from 'react';
import { HashRouter, Navigate, Route, useLocation, useParams, matchPath, Link } from 'react-router-dom';
import HistoryPages from './components/HistoryPages';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FavoritesProvider, useFavorites } from './context/FavoritesContext';
import { RecentPlayersProvider } from './context/RecentPlayersContext';
import { BottomNav, TopNav } from './components/Nav';
import EdgeScrollbar from './components/EdgeScrollbar';
import InstallBanner from './components/InstallBanner';
import NhlCloseWatcher from './components/NhlCloseWatcher';
import useSoccerEnabled from './hooks/useSoccerEnabled';
import { isSoccer } from './utils/soccerLeagues';
import MyTeams from './components/MyTeams';
import PlayerRoster from './components/PlayerRoster';
import TodaysScores from './components/TodaysScores';
import TeamPage from './pages/TeamPage';
import BoxScorePage from './pages/BoxScorePage';
import PlayerPage from './pages/PlayerPage';
import AuthPage from './pages/AuthPage';
import ScoresPage from './pages/ScoresPage';
import StandingsPage from './pages/StandingsPage';
import LeadersPage from './pages/LeadersPage';
import ProfilePage from './pages/ProfilePage';
import StatcastPage from './pages/StatcastPage';
import DFSPage from './pages/DFSPage';
import RankingsPage from './pages/RankingsPage';
import PlayersPage from './pages/PlayersPage';
import TeamsPage from './pages/TeamsPage';
import NhlDemoPage from './pages/NhlDemoPage';
import PlayerCardsPage from './pages/PlayerCardsPage';
import MiLBPage from './pages/MiLBPage';
import PropsPage from './pages/PropsPage';
import NhlPointsPage from './pages/NhlPointsPage';
import NhlColdPage from './pages/NhlColdPage';
import DayLeadersPage from './pages/DayLeadersPage';
import TeamStatsPage, { LegacyTeamStats } from './pages/TeamStatsPage';
import MiLBPlayerPage from './pages/MiLBPlayerPage';
import { PropSyncProvider } from './components/PropSync';
import { readLocal, rememberLocal } from './utils/localStore';
import './index.css';

/* ── Home Dashboard ─────────────────────────────────── */
function Dashboard() {
  const [editMode, setEditMode] = useState(false);
  const { favorites } = useFavorites();
  const { user, signOut } = useAuth();
  const hasContent = favorites.teams.length > 0 || favorites.players.length > 0;

  return (
    <main className="main">
      <MyTeams editMode={editMode} setEditMode={setEditMode} />
      <PlayerRoster editMode={editMode} setEditMode={setEditMode} />
    </main>
  );
}

/* ── App shell with nav ─────────────────────────────── */
function AppShell({ userId }) {
  const { pathname } = useLocation();
  const isSubPage = ['/player/', '/boxscore/', '/team/'].some((p) => pathname.startsWith(p));
  const showStickyTicker = !isSubPage;

  // Ticker visibility — persisted across sessions
  const [tickerVisible, setTickerVisible] = useState(() =>
    readLocal('tickerVisible') !== 'false'
  );
  const toggleTicker = () => {
    const next = !tickerVisible;
    setTickerVisible(next);
    rememberLocal('tickerVisible', String(next));
  };

  return (
    <FavoritesProvider userId={userId}>
      <RecentPlayersProvider userId={userId}>
      <PropSyncProvider>
        <div className="app">
        <div className="app-sticky-header">
          <TopNav />
          <InstallBanner />
          {showStickyTicker && (
            tickerVisible
              ? <TodaysScores compact onCollapse={toggleTicker} />
              : (
                <div className="ticker-collapsed-bar" onClick={toggleTicker}>
                  <span className="ticker-collapsed-label">Scores</span>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </div>
              )
          )}
        </div>
        <div className="app-body">
          <HistoryPages render={appRoutes} />
        </div>
        <NhlCloseWatcher userId={userId} />
        <BottomNav />
        <EdgeScrollbar />
        </div>
      </PropSyncProvider>
      </RecentPlayersProvider>
    </FavoritesProvider>
  );
}

function SoccerRoute({ children }) {
  const { sport } = useParams();
  const soccerOn = useSoccerEnabled();
  if (isSoccer(sport) && !soccerOn) return <Navigate to="/" replace />;
  return children;
}

function appRoutes() {
  return (
    <>
      <Route path="/"          element={<Dashboard />} />
      <Route path="/scores"    element={<main className="main"><ScoresPage /></main>} />
      <Route path="/standings" element={<main className="main"><StandingsPage /></main>} />
      <Route path="/leaders"   element={<main className="main"><LeadersPage /></main>} />
      <Route path="/me"        element={<main className="main"><ProfilePage /></main>} />
      <Route path="/player/milb/:playerId"             element={<main className="main"><MiLBPlayerPage /></main>} />
      <Route path="/player/:sport/:playerId"          element={<main className="main"><SoccerRoute><PlayerPage /></SoccerRoute></main>} />
      <Route path="/statcast/mlb/:playerId"            element={<main className="main"><StatcastPage /></main>} />
      <Route path="/dfs"                               element={<main className="main"><DFSPage /></main>} />
      <Route path="/demo/nhl"                          element={<main className="main"><NhlDemoPage /></main>} />
      <Route path="/player-cards"                      element={<main className="main"><PlayerCardsPage /></main>} />
      <Route path="/rankings"                          element={<main className="main"><RankingsPage /></main>} />
      <Route path="/players"                           element={<main className="main"><PlayersPage /></main>} />
      <Route path="/teams"                             element={<main className="main"><TeamsPage /></main>} />
      <Route path="/boxscore/:sport/:gameId"           element={<main className="main"><SoccerRoute><BoxScorePage /></SoccerRoute></main>} />
      <Route path="/team/:sport/:teamId"               element={<main className="main"><SoccerRoute><TeamPage /></SoccerRoute></main>} />
      <Route path="/milb"                              element={<main className="main"><MiLBPage /></main>} />
      <Route path="/props"                             element={<main className="main"><PropsPage /></main>} />
      <Route path="/nhl-points"                        element={<main className="main"><NhlPointsPage /></main>} />
      <Route path="/nhl-cold"                          element={<main className="main"><NhlColdPage /></main>} />
      <Route path="/top"                               element={<main className="main"><DayLeadersPage /></main>} />
      <Route path="/team-stats"                        element={<main className="main"><TeamStatsPage /></main>} />
      <Route path="/team-stats/:sport"                 element={<main className="main"><TeamStatsPage /></main>} />
      <Route path="/team-stats/:sport/:teamId"         element={<main className="main"><TeamStatsPage /></main>} />
      <Route path="/nhl-teams"                         element={<LegacyTeamStats sport="nhl" />} />
      <Route path="/nhl-teams/:teamId"                 element={<LegacyTeamStats sport="nhl" />} />
      <Route path="/nba-teams"                         element={<LegacyTeamStats sport="nba" />} />
      <Route path="/nba-teams/:teamId"                 element={<LegacyTeamStats sport="nba" />} />
    </>
  );
}

function AppInner() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="auth-loading">
        <div className="auth-spinner" />
      </div>
    );
  }

  if (!user) return <AuthPage />;

  return (
    <HashRouter>
      <AppShell userId={user.id} />
    </HashRouter>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}
