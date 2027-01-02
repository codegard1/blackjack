export enum StoreName {
  DECKSTORE = 'DECKSTORE',
  PLAYERSTORE = 'PLAYERSTORE',
  SETTINGSTORE = 'SETTINGSTORE',
  GAMESTORE = 'GAMESTORE',
  PROFILESTORE = 'PROFILESTORE',
  /** this browser's owner id and last sync time; survives Clear application data */
  SYNCSTORE = 'SYNCSTORE',
  /** the characters' stats summed across every table, as the server last sent them */
  COMMUNITYSTORE = 'COMMUNITYSTORE',
  /** the Texas Hold'em table in progress */
  HOLDEMSTORE = 'HOLDEMSTORE',
  /** which game this browser last had open */
  CASINOSTORE = 'CASINOSTORE',
}

