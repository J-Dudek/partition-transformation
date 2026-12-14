/**
 * jsdom ne sait pas ouvrir un `<dialog>` en modale : `showModal()` et `close()` minimaux qui
 * suivent l'attribut `open` et émettent `close` comme un navigateur. Sans effet là où ils existent.
 */
export function emulateDialogs(): void {
  const dialog: Partial<Pick<HTMLDialogElement, 'showModal' | 'close'>> =
    HTMLDialogElement.prototype;
  dialog.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  dialog.close ??= function (this: HTMLDialogElement) {
    if (this.open) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    }
  };
}
