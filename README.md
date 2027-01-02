# Chris's Casino

### Introduction
This project is a playground. It was originally started to help me learn web development and game logic, but it has evolved over time (with artificial assistance) into a small casino: a complete blackjack game and fixed-limit Texas Hold'em, played against the same cast of computer characters. It was called Chris's Blackjack until Hold'em arrived; the repository and the site's address keep the old name.

![image](docs/screenshot1.png)

![image](docs/screenshot2.png)

### How to Play
1. Clone the repo
2. `cd` into the repo directory
3. Use Node.js 26 (the version in `.nvmrc`); 24.15+ also works
4. Run `npm install`
5. Optionally copy `.env.example` to `.env` and fill in the MongoDB values (see [Cloud sync](docs/cloud-sync.md)); without them the game runs from browser storage alone
6. Run `npm start`
7. Navigate to `http://localhost:3000`

Run `npm test` for the test suite (`npm run test:coverage` also measures coverage, writes a report to `coverage/`, and fails below the thresholds in `vite.config.ts`), `npm run typecheck` for TypeScript checks, `npm run lint` for ESLint, and `npm run build` to create the static site in `dist/`. GitHub Actions runs all four on every pull request and push to `main`, along with `npm audit` for the packages that ship. Dependabot proposes dependency updates weekly.

#### Technologies Used
* [React](https://react.dev/) 19
* TypeScript
* [Vite](https://vite.dev/) and [Vitest](https://vitest.dev/)
* [Fluent UI](https://react.fluentui.dev/) v9
* [Netlify Functions](https://docs.netlify.com/build/functions/overview/) and [MongoDB Atlas](https://www.mongodb.com/atlas) for cloud sync of player profiles
* Deck logic adapted from [node-shuffle](https://github.com/codegard1/node-shuffle) (forked)

#### Games
Choose the game from the menu beside the app's name. The game can be changed between hands, not during one, and the app reopens on the game you last played.

Every player, human or computer, has **one wallet** for all games: what you win or lose at one table goes with you to the other. A human who cannot cover a table's minimum is staked a fresh $1,000 by the house; a computer player who runs out leaves to work and comes back when they have earned enough.

#### Texas Hold'em rules
* Fixed-limit Hold'em against up to four computer players, who play to their own temperament. Faxe deals and does not play.
* Blinds are $10 and $20. Bets and raises are $20 before and on the flop and $40 on the turn and river, with a bet and three raises allowed on each round.
* With two players the button posts the small blind and acts first before the flop.
* A player short of chips can go all-in; side pots are worked out for the others, an all-in raise smaller than a full raise does not reopen the betting, and a bet nobody calls is returned.
* At the showdown the best five cards from a player's two and the five on the board win; equal hands split the pot.
* Keyboard: F folds, C checks or calls, B or R bets or raises, Enter or N deals the next hand.
* Open **Hold'em rules** from the book icon in the header for the full in-app guide. The hand history is in the drawer under the table.
* Not yet: no-limit betting, cloud sync of a hand in progress, and lifetime statistics for Hold'em (see issues #273 to #276).

#### Blackjack rules
* Play against a dealer (hits below 17 by default; configurable for soft 17) with up to four computer players.
* Options control deck count (1, 2, 6, or 8), dealer soft 17 behavior, blackjack payout (3:2 or 6:5), resplitting, doubling after a split, insurance, and late surrender; changes apply on the next hand.
* Each round starts with a minimum ante, with optional increments before dealing or during your turn. Play proceeds from you, to computer players, to the dealer.
* Natural 21s pay at the selected rate; Double Down and Split are available when your bank can cover the stake.
* Open **Blackjack rules** from the book icon in the header for the full in-app guide.

#### Documentation
* [Characters](docs/characters.md) — computer player personalities, Le Guin-inspired jobs, pixel-art portraits, and history simulation
* [Table Behavior and Features](docs/table-behavior.md) — PWA/offline support, strategy hints, appearance settings, layout, pot, and notifications
* [Cloud Sync](docs/cloud-sync.md) — MongoDB Atlas, Netlify Functions, Netlify Identity, and local/Atlas setup

#### Wish List
* Flip newly dealt cards as they land
