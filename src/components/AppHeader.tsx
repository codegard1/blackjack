// React
import React from "react";

import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  Divider,
  Link,
  Menu,
  MenuButton,
  MenuGroup,
  MenuGroupHeader,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { BookOpen24Regular, Info24Regular, People24Regular, Settings24Regular } from '@fluentui/react-icons';

// Local Resources
import { useCasino, usePlayersDialog } from '../context';
import { CASINO_GAMES, gameName, isCasinoGame } from '../functions/casino';
import { AppLogo } from './AppLogo';
import { LazyBoundary, createLazy } from './LazyBoundary';

const RulesDialog = createLazy(() => import('./RulesDialog').then((m) => ({ default: m.RulesDialog })));
const HoldemRulesDialog = createLazy(() => import('../games/holdem/HoldemRulesDialog').then((m) => ({ default: m.HoldemRulesDialog })));
import { PAGE_GUTTER } from '../theme/layout';
import { description, repository, version } from '../../package.json';

export const APP_NAME = "Chris's Casino";

const useStyles = makeStyles({
  header: {
    position: 'sticky',
    top: 0,
    zIndex: 10,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacingHorizontalM,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL}`,
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusXLarge,
    boxShadow: tokens.shadow8,
    marginBottom: PAGE_GUTTER,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    minWidth: 0,
  },
  title: {
    margin: 0,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    // on a phone the name gives its room to the game menu; it stays for screen readers
    '@media (max-width: 559.98px)': {
      position: 'absolute',
      width: '1px',
      height: '1px',
      margin: '-1px',
      clip: 'rect(0, 0, 0, 0)',
    },
  },
  gameButton: {
    flexShrink: 0,
    minWidth: 0,
    whiteSpace: 'nowrap',
  },
  actions: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
    flexShrink: 0,
  },
  about: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
  },
  aboutHero: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
  },
  aboutMeta: {
    display: 'grid',
    gridTemplateColumns: 'max-content 1fr',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalXS,
    margin: 0,
  },
  term: {
    color: tokens.colorNeutralForeground3,
  },
  definition: {
    margin: 0,
  },
});

const repositoryUrl = typeof repository === 'string' ? repository : repository.url;

export interface IAppHeaderProps {
  isOptionsOpen?: boolean;
  onToggleOptions?: () => void;
}

/**
 * Sticky app bar with the app name, an About dialog, and the settings toggle
 */
export const AppHeader: React.FC<IAppHeaderProps> = React.memo(({ onToggleOptions }) => {
  const styles = useStyles();

  const openPlayers = usePlayersDialog();
  const { game, canSwitchGame, selectGame } = useCasino();
  const rulesLabel = game === 'holdem' ? "Hold'em rules" : 'Blackjack rules';
  const [isRulesOpen, setRulesOpen] = React.useState(false);
  const [hasOpenedRules, setHasOpenedRules] = React.useState(false);
  const openRules = () => {
    setHasOpenedRules(true);
    setRulesOpen(true);
  };

  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <AppLogo size={32} />
        <Text as="h1" size={500} weight="semibold" className={styles.title}>{APP_NAME}</Text>
        <Menu
          checkedValues={{ game: [game] }}
          onCheckedValueChange={(_, data) => {
            const chosen = data.checkedItems[0];
            if (isCasinoGame(chosen)) selectGame(chosen);
          }}
        >
          <MenuTrigger disableButtonEnhancement>
            <MenuButton appearance="subtle" className={styles.gameButton} aria-label={`Game: ${gameName(game)}`}>
              {game === 'holdem' ? "Hold'em" : gameName(game)}
            </MenuButton>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuGroup>
                <MenuGroupHeader>{canSwitchGame ? 'Choose a game' : 'Finish the hand to change games'}</MenuGroupHeader>
                {CASINO_GAMES.map((item) => (
                  <MenuItemRadio key={item.id} name="game" value={item.id} disabled={!canSwitchGame && item.id !== game}>
                    {item.name}
                  </MenuItemRadio>
                ))}
              </MenuGroup>
            </MenuList>
          </MenuPopover>
        </Menu>
      </div>

      <div className={styles.actions}>
        <Tooltip content={rulesLabel} relationship="label">
          <Button appearance="subtle" aria-label={rulesLabel} aria-haspopup="dialog" icon={<BookOpen24Regular />} onClick={openRules} />
        </Tooltip>
        {hasOpenedRules && (
          <LazyBoundary label={rulesLabel} open={isRulesOpen} onDismiss={() => setRulesOpen(false)}>
            {game === 'holdem'
              ? <HoldemRulesDialog open={isRulesOpen} onOpenChange={setRulesOpen} />
              : <RulesDialog open={isRulesOpen} onOpenChange={setRulesOpen} />}
          </LazyBoundary>
        )}
        <Tooltip content="Players" relationship="label">
          <Button appearance="subtle" aria-label="Players" aria-haspopup="dialog" icon={<People24Regular />} onClick={openPlayers} />
        </Tooltip>
        <Dialog>
          <Tooltip content="About" relationship="label">
            <DialogTrigger disableButtonEnhancement>
              <Button appearance="subtle" aria-label="About" aria-haspopup="dialog" icon={<Info24Regular />} />
            </DialogTrigger>
          </Tooltip>
          <DialogSurface>
            <DialogBody>
              <DialogTitle>About {APP_NAME}</DialogTitle>
              <DialogContent className={styles.about}>
                <div className={styles.aboutHero}>
                  <AppLogo size={56} />
                  <div>
                    <Text as="p" size={500} weight="semibold" block>{APP_NAME}</Text>
                    <Text as="p" block>Version {version}</Text>
                  </div>
                </div>
                <Text as="p" block>
                  {description}. At blackjack, you and up to four computer players each take on a
                  dealer who hits below 17. At Texas Hold'em, you play the same characters at a
                  fixed-limit table. One wallet goes with you from game to game.
                </Text>
                <Divider />
                <dl className={styles.aboutMeta}>
                  <dt className={styles.term}>Author</dt>
                  <dd className={styles.definition}>Chris Odegard</dd>
                  <dt className={styles.term}>Built with</dt>
                  <dd className={styles.definition}>React, TypeScript, Fluent UI and Vite</dd>
                  <dt className={styles.term}>Source</dt>
                  <dd className={styles.definition}>
                    <Link href={repositoryUrl} target="_blank" rel="noopener noreferrer" inline>{repositoryUrl.replace(/^https?:\/\//, '')}</Link>
                  </dd>
                </dl>
                <Text as="p" size={200} className={styles.term} block>
                  Your game and settings are saved in this browser, and you can sign in with Netlify in Players to sync across browsers.
                </Text>
              </DialogContent>
              <DialogActions>
                <DialogTrigger disableButtonEnhancement>
                  <Button appearance="primary">OK</Button>
                </DialogTrigger>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>

        <Tooltip content="Settings" relationship="label">
          <Button appearance="subtle" aria-label="Settings" aria-haspopup="dialog" icon={<Settings24Regular />} onClick={onToggleOptions} />
        </Tooltip>
      </div>
    </header>
  );
});
