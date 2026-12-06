/**
 * The orientations a `<Modal>` leaves the app free to use. A RN `Modal` without `supportedOrientations`
 * makes iOS force portrait while it is open, so a menu opened over a landscape player rotated the app.
 * Every Modal that can open over a landscape surface passes this.
 */
export const MODAL_ORIENTATIONS = ['portrait', 'landscape', 'landscape-left', 'landscape-right'] as const
