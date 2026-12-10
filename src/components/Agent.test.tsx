import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameContext, GameDispatchContext, createGameState } from '../context';
import { GameAction, GameStatus } from '../enums';
import { GameReducerAction } from '../interfaces';
import { Agent, BOT_ACTION_DELAY_MS, DEALER_ACTION_DELAY_MS } from './Agent';

const createAgentTree = (
  gameState: ReturnType<typeof createGameState>,
  gameDispatch: (action: GameReducerAction) => void,
  dealerHasControl: boolean,
  isPaused = false,
) => (
  <GameContext.Provider value={gameState}>
    <GameDispatchContext.Provider value={gameDispatch}>
      <Agent
        hasControl={dealerHasControl}
        gameStatus={gameState.gameStatus}
        handValue={{ aceAsEleven: 16, aceAsOne: 16, highest: 16 }}
        playerKey="dealer"
        isPaused={isPaused}
      />
    </GameDispatchContext.Provider>
  </GameContext.Provider>
);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00.500Z'));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('dealer autoplay', () => {
  it('schedules only one draw across rerenders while the dealer owns the turn', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    gameState.dealerHasControl = true;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    const tree = createAgentTree(gameState, gameDispatch, true);
    const { rerender } = render(tree);

    rerender(createAgentTree(gameState, gameDispatch, true));
    act(() => vi.advanceTimersByTime(DEALER_ACTION_DELAY_MS));

    const drawCalls = gameDispatch.mock.calls.filter(([action]) => action.type === GameAction.Draw);
    expect(drawCalls).toHaveLength(1);
    expect(drawCalls[0][0]).toMatchObject({
      playerKey: 'dealer',
      numberOfCards: 1,
    });
  });

  it('cancels a pending dealer action when control is removed', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    gameState.dealerHasControl = true;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    const { rerender } = render(createAgentTree(gameState, gameDispatch, true));

    gameState.dealerHasControl = false;
    rerender(createAgentTree(gameState, gameDispatch, false));
    act(() => vi.advanceTimersByTime(DEALER_ACTION_DELAY_MS));

    expect(gameDispatch).not.toHaveBeenCalled();
  });

  it('waits while paused, then acts after the full delay', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    gameState.dealerHasControl = true;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    const { rerender } = render(createAgentTree(gameState, gameDispatch, true, true));

    act(() => vi.advanceTimersByTime(DEALER_ACTION_DELAY_MS * 2));
    expect(gameDispatch).not.toHaveBeenCalled();

    rerender(createAgentTree(gameState, gameDispatch, true, false));
    act(() => vi.advanceTimersByTime(DEALER_ACTION_DELAY_MS - 1));
    expect(gameDispatch).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(gameDispatch).toHaveBeenCalledTimes(1);
  });

  it('stands when the dealer total reaches seventeen', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    gameState.dealerHasControl = true;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    const { rerender } = render(createAgentTree(gameState, gameDispatch, true));

    rerender(
      <GameContext.Provider value={gameState}>
        <GameDispatchContext.Provider value={gameDispatch}>
          <Agent
            hasControl
            gameStatus={gameState.gameStatus}
            handValue={{ aceAsEleven: 17, aceAsOne: 7, highest: 17 }}
            playerKey="dealer"
          />
        </GameDispatchContext.Provider>
      </GameContext.Provider>,
    );
    act(() => vi.advanceTimersByTime(DEALER_ACTION_DELAY_MS));

    expect(gameDispatch).toHaveBeenCalledWith({ type: GameAction.Stay, playerKey: 'dealer' });
  });

  it("plays a computer character's chosen move after its own delay", () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    render(
      <GameContext.Provider value={gameState}>
        <GameDispatchContext.Provider value={gameDispatch}>
          <Agent hasControl gameStatus={gameState.gameStatus} handValue={{ aceAsEleven: 11, aceAsOne: 11, highest: 11 }} cardCount={2} playerKey="shevek" decide={() => 'double'} delayMs={BOT_ACTION_DELAY_MS} />
        </GameDispatchContext.Provider>
      </GameContext.Provider>,
    );

    act(() => vi.advanceTimersByTime(BOT_ACTION_DELAY_MS - 1));
    expect(gameDispatch).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(gameDispatch).toHaveBeenCalledWith({ type: GameAction.DoubleDown, playerKey: 'shevek' });
  });

  it('dispatches a split for the active hand selected by its strategy', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    render(
      <GameContext.Provider value={gameState}>
        <GameDispatchContext.Provider value={gameDispatch}>
          <Agent
            hasControl
            gameStatus={gameState.gameStatus}
            handValue={{ aceAsEleven: 16, aceAsOne: 16, highest: 16 }}
            playerKey="shevek"
            handIndex={1}
            decide={() => 'split'}
            delayMs={BOT_ACTION_DELAY_MS}
          />
        </GameDispatchContext.Provider>
      </GameContext.Provider>,
    );

    act(() => vi.advanceTimersByTime(BOT_ACTION_DELAY_MS));
    expect(gameDispatch).toHaveBeenCalledWith({ type: GameAction.Split, playerKey: 'shevek', handIndex: 1 });
  });

  it('dispatches Surrender when the strategy chooses surrender (#221)', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    render(
      <GameContext.Provider value={gameState}>
        <GameDispatchContext.Provider value={gameDispatch}>
          <Agent
            hasControl
            gameStatus={gameState.gameStatus}
            handValue={{ aceAsEleven: 16, aceAsOne: 16, highest: 16 }}
            cardCount={2}
            playerKey="shevek"
            decide={() => 'surrender'}
            delayMs={BOT_ACTION_DELAY_MS}
          />
        </GameDispatchContext.Provider>
      </GameContext.Provider>,
    );

    act(() => vi.advanceTimersByTime(BOT_ACTION_DELAY_MS));
    expect(gameDispatch).toHaveBeenCalledWith({ type: GameAction.Surrender, playerKey: 'shevek' });
  });

  it('reschedules after a split when handCount increases even if hand 0 keeps the same total and card count (#221)', () => {
    const gameState = createGameState();
    gameState.gameStatus = GameStatus.InProgress;
    const gameDispatch = vi.fn<(action: GameReducerAction) => void>();
    const makeTree = (handCount: number, move: 'split' | 'stay') => (
      <GameContext.Provider value={gameState}>
        <GameDispatchContext.Provider value={gameDispatch}>
          <Agent
            hasControl
            gameStatus={gameState.gameStatus}
            handValue={{ aceAsEleven: 16, aceAsOne: 16, highest: 16 }}
            cardCount={2}
            handCount={handCount}
            handIndex={0}
            playerKey="shevek"
            decide={() => move}
            delayMs={BOT_ACTION_DELAY_MS}
          />
        </GameDispatchContext.Provider>
      </GameContext.Provider>
    );

    const { rerender } = render(makeTree(1, 'split'));
    act(() => vi.advanceTimersByTime(BOT_ACTION_DELAY_MS));
    expect(gameDispatch).toHaveBeenCalledWith({ type: GameAction.Split, playerKey: 'shevek' });

    // After splitting 8-8, hand 0 draws another 8 (still total 16, cardCount 2, handIndex 0)
    rerender(makeTree(2, 'stay'));
    act(() => vi.advanceTimersByTime(BOT_ACTION_DELAY_MS));
    expect(gameDispatch).toHaveBeenCalledWith({ type: GameAction.Stay, playerKey: 'shevek' });
  });
});
