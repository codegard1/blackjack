// React
import React from 'react';

// FluentUI
import { Card, FluentProvider, Text, makeStyles, tokens } from '@fluentui/react-components';

// Local Resources
import './App.css';
import { AppHeader, Table } from './components';
import { LazyBoundary, createLazy } from './components/LazyBoundary';

const HoldemTable = createLazy(() => import('./games/holdem/HoldemTable').then((m) => ({ default: m.HoldemTable })));
const OptionsPanel = createLazy(() => import('./components/OptionsPanel').then((m) => ({ default: m.OptionsPanel })));
const PlayersDialog = createLazy(() => import('./components/PlayersDialog').then((m) => ({ default: m.PlayersDialog })));
import { CasinoContext, CasinoContextValue, GameContext, GameDispatchContext, GameStatusContext, PlayersDialogContext, ProfileContext, ProfileDispatchContext, SettingContext, SettingDispatchContext, useSettingContext } from './context';
import { GameAction, GameStatus } from './enums';
import { CasinoGame, allPlayers, botAccountsFor, collectStats, defaultProfileState, diffStats, gameReducer, isBetweenHands, isHuman, loadActiveGame, loadGameState, loadProfiles, loadSettings, profileReducer, rosterSignature, saveActiveGame, saveGameState, saveProfiles, saveSettings, seatsFor, settingReducer, signOutNetlify, stampAction, useCommunitySync, useGameSync, useNetlifyAuth, useProfileSync, useSettingSync, useTabLock } from './functions';
import { HoldemContext } from './games/holdem/HoldemContext';
import { useHoldemTable } from './games/holdem/useHoldemTable';
import { GameReducerAction } from './interfaces';
import { PlayerStats } from './types';
import { createAppTheme, isDarkMode, PAGE_GUTTER, resolveThemeMode, usePrefersDark } from './theme';

// The page behind the table: a striped felt drawn from the brand color, so it follows
// the accent and the light or dark mode. Fluent's tokens resolve inside the provider.
// It is a column at least as tall as the window, so the table can fill what the header
// leaves; the table sits PAGE_GUTTER from the header and from the other three edges.
const useStyles = makeStyles({
  shell: {
    display: 'flex',
    flexDirection: 'column',
    minHeight: ['100vh', '100dvh'],
    padding: `0 ${PAGE_GUTTER} ${PAGE_GUTTER}`,
    boxSizing: 'border-box',
    color: tokens.colorNeutralForeground1,
    backgroundColor: tokens.colorNeutralBackground3,
    backgroundImage: `linear-gradient(63deg, ${tokens.colorBrandStroke2} 23%, transparent 23%), linear-gradient(63deg, transparent 74%, ${tokens.colorBrandStroke2} 78%), linear-gradient(63deg, transparent 34%, ${tokens.colorBrandStroke2} 38%, ${tokens.colorBrandStroke2} 58%, transparent 62%)`,
    backgroundPosition: '7px 0, 0 0, 0 0',
    backgroundSize: '16px 48px',
  },
  tabBlocked: {
    margin: 'auto',
    maxWidth: '420px',
    padding: tokens.spacingHorizontalXL,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    textAlign: 'center',
  },
});

const ActiveGame: React.FC = () => {
  // State from context
  const { settings, toggleSetting } = useSettingContext();
  const [gameState, dispatchGame] = React.useReducer(gameReducer, undefined, loadGameState);
  // every action is given its time and a random seed here, so the reducer needs neither the clock nor Math.random
  const gameDispatch = React.useCallback((action: GameReducerAction) => dispatchGame(stampAction(action)), []);
  const [profiles, profileDispatch] = React.useReducer(profileReducer, undefined, loadProfiles);
  // One game is on the table at a time. Each profile has one wallet, which it takes to either game.
  const [activeGame, setActiveGame] = React.useState<CasinoGame>(loadActiveGame);
  React.useEffect(() => saveActiveGame(activeGame), [activeGame]);
  const holdemTable = useHoldemTable(profiles, profileDispatch, activeGame === 'holdem');
  const holdemDispatch = holdemTable.dispatch;
  // The Players dialog and Options drawer open from the header and end-of-hand controls
  const [isPlayersOpen, setPlayersOpen] = React.useState(false);
  const [hasOpenedPlayers, setHasOpenedPlayers] = React.useState(false);
  const [isPasswordRecovery, setPasswordRecovery] = React.useState(false);
  const [isOptionsOpen, setOptionsOpen] = React.useState(false);
  const [hasOpenedOptions, setHasOpenedOptions] = React.useState(false);
  const openPlayers = React.useCallback(() => {
    setHasOpenedPlayers(true);
    setPlayersOpen(true);
  }, []);
  const toggleOptions = React.useCallback(() => {
    setHasOpenedOptions(true);
    setOptionsOpen((open) => !open);
  }, []);

  // Persist game and player profiles so a reload resumes where the player left off.
  // Game persistence is debounced so rapid sequential dispatches coalesce into one
  // localStorage write, while pagehide/visibilitychange/unmount flush pending writes.
  const latestGameStateRef = React.useRef(gameState);
  const hasMountedGameRef = React.useRef(false);
  const gameSaveDirtyRef = React.useRef(false);
  const gameSaveTimerRef = React.useRef<number | undefined>(undefined);
  React.useEffect(() => {
    latestGameStateRef.current = gameState;
    if (!hasMountedGameRef.current) {
      hasMountedGameRef.current = true;
      return;
    }
    gameSaveDirtyRef.current = true;
    window.clearTimeout(gameSaveTimerRef.current);
    gameSaveTimerRef.current = window.setTimeout(() => {
      gameSaveTimerRef.current = undefined;
      if (gameSaveDirtyRef.current) {
        gameSaveDirtyRef.current = false;
        saveGameState(latestGameStateRef.current);
      }
    }, 250);
  }, [gameState]);
  React.useEffect(() => {
    const flushGameSave = () => {
      window.clearTimeout(gameSaveTimerRef.current);
      gameSaveTimerRef.current = undefined;
      if (gameSaveDirtyRef.current) {
        gameSaveDirtyRef.current = false;
        saveGameState(latestGameStateRef.current);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushGameSave();
    };
    window.addEventListener('pagehide', flushGameSave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushGameSave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushGameSave();
    };
  }, []);
  React.useEffect(() => saveProfiles(profiles), [profiles]);
  // and keep the profiles, settings and the game in step with the server, when there is one
  useNetlifyAuth({
    onRemoteSignOut: () => {
      setPasswordRecovery(false);
      const defaults = defaultProfileState();
      profileDispatch({ type: 'reset' });
      toggleSetting({ key: 'reset' });
      gameDispatch({ type: GameAction.ResetGame, clearActivityLog: true });
      gameDispatch({ type: GameAction.NewGame, players: seatsFor(defaults), botAccounts: botAccountsFor(defaults) });
      holdemDispatch({ type: 'reset' });
      signOutNetlify();
    },
    onPasswordRecovery: () => {
      setPasswordRecovery(true);
      openPlayers();
    },
  });
  useProfileSync(profiles, profileDispatch);
  useSettingSync(settings, toggleSetting);
  // the blackjack table is synced only while it is the game in play
  useGameSync(gameState, gameDispatch, activeGame === 'blackjack' ? {} : { enabled: false });
  // and pick up what every other table has played with the characters
  useCommunitySync();

  // Evaluate game whenever the status changes, or a new round reaches the same
  // status (a natural can end a round in the same action that starts it).
  // Start from the loaded status so a restored round that already ended is not
  // paid out a second time; settlement is also guarded by gameStatusFlag.
  const statusKey = `${gameState.round}:${gameState.gameStatus}`;
  const lastEvaluatedStatus = React.useRef(statusKey);
  React.useEffect(() => {
    if (lastEvaluatedStatus.current === statusKey) return;
    lastEvaluatedStatus.current = statusKey;
    gameDispatch({ type: GameAction.EvaluateGame });
  }, [statusKey, gameState.gameStatus, gameDispatch]);

  // When a round settles (or starts and advances away work), carry each player's stat
  // deltas and character accounts back to their profile. Using per-hand deltas ensures
  // newer cloud/merged profile totals are never overwritten by stale seat snapshots.
  const wasSettled = React.useRef(gameState.gameStatusFlag);
  const lastSyncedRound = React.useRef(`${gameState.round}:${gameState.turnCount}`);
  const lastSeatStats = React.useRef(collectStats(allPlayers(gameState.playerStore)));
  React.useEffect(() => {
    const wasSettledBefore = wasSettled.current;
    wasSettled.current = gameState.gameStatusFlag;
    const roundKey = `${gameState.round}:${gameState.turnCount}`;
    const roundStarted = lastSyncedRound.current !== roundKey && gameState.gameStatus !== GameStatus.Init && gameState.turnCount > 0;
    lastSyncedRound.current = roundKey;

    const currentStats = collectStats(allPlayers(gameState.playerStore));
    if ((!wasSettledBefore && gameState.gameStatusFlag) || roundStarted) {
      const deltas: Record<string, Partial<PlayerStats>> = {};
      for (const [id, stats] of Object.entries(currentStats)) {
        const delta = diffStats(lastSeatStats.current[id], stats);
        if (delta) deltas[id] = delta;
      }
      if (Object.keys(deltas).length > 0 || gameState.botAccounts) {
        profileDispatch({
          type: 'syncStats',
          deltas,
          botAccounts: gameState.botAccounts,
        });
      }
    }
    lastSeatStats.current = currentStats;
  }, [gameState]);

  // At the blackjack table the human's bank is their wallet: every change to it is carried
  // to their profile, so the money follows them to another game and a hand that is
  // abandoned is not refunded.
  const humanSeat = React.useMemo(() => allPlayers(gameState.playerStore).find(isHuman), [gameState.playerStore]);
  const humanSeatKey = humanSeat?.key;
  const humanSeatBank = humanSeat?.bank;
  const humanWallet = profiles.profiles.find((profile) => profile.id === humanSeatKey)?.bank;
  const isBlackjackSeated = activeGame === 'blackjack' && gameState.gameStatus !== GameStatus.Init;
  React.useEffect(() => {
    if (!isBlackjackSeated || humanSeatKey === undefined || humanSeatBank === undefined) return;
    if (humanWallet !== humanSeatBank) profileDispatch({ type: 'syncStats', banks: { [humanSeatKey]: humanSeatBank } });
  }, [isBlackjackSeated, humanSeatKey, humanSeatBank, humanWallet]);

  // The game can change between hands, not during one. Changing games clears the blackjack
  // table: everyone's money is already in their wallets, and the next game there starts from them.
  const isBlackjackBusy = gameState.gameStatus !== GameStatus.Init && !isBetweenHands(gameState);
  const isHoldemBusy = holdemTable.state.phase === 'playing' || (holdemTable.state.phase === 'complete' && !holdemTable.state.isWalletSettled);
  const canSwitchGame = activeGame === 'blackjack' ? !isBlackjackBusy : !isHoldemBusy;
  const isBlackjackSeatedAtAll = gameState.gameStatus !== GameStatus.Init;
  const casino = React.useMemo<CasinoContextValue>(() => ({
    game: activeGame,
    canSwitchGame,
    selectGame: (game) => {
      if (game === activeGame || !canSwitchGame) return;
      // whichever way the player goes, a blackjack table that is set up is cleared, so its seats
      // cannot hold money the wallets have since won or lost elsewhere
      if (isBlackjackSeatedAtAll) gameDispatch({ type: GameAction.ResetGame });
      setActiveGame(game);
    },
    resetHoldem: () => holdemDispatch({ type: 'reset' }),
  }), [activeGame, canSwitchGame, isBlackjackSeatedAtAll, gameDispatch, holdemDispatch]);

  // A roster change between hands seats the new players at once. During a hand it is
  // ignored here, and the Next hand button applies it when the hand is over.
  const rosterKey = rosterSignature(seatsFor(profiles));
  const lastRosterKey = React.useRef(rosterKey);
  const betweenHands = isBetweenHands(gameState);
  React.useEffect(() => {
    if (lastRosterKey.current === rosterKey) return;
    lastRosterKey.current = rosterKey;
    if (betweenHands) {
      gameDispatch({ type: GameAction.SetRoster, players: seatsFor(profiles), botAccounts: botAccountsFor(profiles) });
    }
  }, [rosterKey, betweenHands, profiles, gameDispatch]);

  return (
    <CasinoContext.Provider value={casino}>
    <HoldemContext.Provider value={holdemTable}>
    <ProfileContext.Provider value={profiles}>
      <ProfileDispatchContext.Provider value={profileDispatch}>
        <GameContext.Provider value={gameState}>
          <GameStatusContext.Provider value={gameState.gameStatus}>
          <GameDispatchContext.Provider value={gameDispatch}>
            <PlayersDialogContext.Provider value={openPlayers}>
              <AppHeader isOptionsOpen={isOptionsOpen} onToggleOptions={toggleOptions} />
              {hasOpenedOptions && (
                <LazyBoundary label="Settings" open={isOptionsOpen} onDismiss={() => setOptionsOpen(false)}>
                  <OptionsPanel open={isOptionsOpen} onOpenChange={setOptionsOpen} />
                </LazyBoundary>
              )}
              <div className="app-content">
                {activeGame === 'holdem' ? (
                  <LazyBoundary label="Texas Hold'em">
                    <HoldemTable />
                  </LazyBoundary>
                ) : <Table />}
              </div>
              {hasOpenedPlayers && (
                <LazyBoundary label="Players" open={isPlayersOpen} onDismiss={() => setPlayersOpen(false)}>
                  <PlayersDialog
                    open={isPlayersOpen}
                    onOpenChange={setPlayersOpen}
                    passwordRecovery={isPasswordRecovery}
                    onPasswordRecoveryDone={() => setPasswordRecovery(false)}
                  />
                </LazyBoundary>
              )}
            </PlayersDialogContext.Provider>
          </GameDispatchContext.Provider>
          </GameStatusContext.Provider>
        </GameContext.Provider>
      </ProfileDispatchContext.Provider>
    </ProfileContext.Provider>
    </HoldemContext.Provider>
    </CasinoContext.Provider>
  );
};

// Main Component
const App = () => {
  const styles = useStyles();
  const hasLock = useTabLock();
  const [settings, toggleSetting] = React.useReducer(settingReducer, undefined, loadSettings);
  React.useEffect(() => saveSettings(settings), [settings]);

  // Fluent theme from the appearance settings; 'system' follows the OS preference
  const prefersDark = usePrefersDark();
  const themeMode = resolveThemeMode(settings.themeMode, prefersDark);
  const theme = createAppTheme(themeMode, settings.accent);

  return (
    <FluentProvider theme={theme} style={{ colorScheme: isDarkMode(themeMode) ? 'dark' : 'light' }}>
      {/* The shell is a child, not the provider itself: Fluent copies the provider's
          classes onto its portal layer, which would paint the felt over every popup */}
      <div className={styles.shell} data-theme-mode={themeMode} data-accent={settings.accent}>
        <SettingContext.Provider value={settings}>
          <SettingDispatchContext.Provider value={toggleSetting}>
            {hasLock === true && <ActiveGame />}
            {hasLock === false && (
              <Card className={styles.tabBlocked} role="status">
                <Text as="h2" size={500} weight="semibold">The game is open in another tab</Text>
                <Text size={300}>
                  Close the other tab to play here. This tab will resume automatically once it closes.
                </Text>
              </Card>
            )}
          </SettingDispatchContext.Provider>
        </SettingContext.Provider>
      </div>
    </FluentProvider>
  );
};

export default App;
