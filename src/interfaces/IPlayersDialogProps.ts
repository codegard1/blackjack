export interface IPlayersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  passwordRecovery?: boolean;
  onPasswordRecoveryDone?: () => void;
}
