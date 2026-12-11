/** The id of a period's action button (a closed month's Reopen), so a screen can return focus to it when a
 * review closes. */
export const periodActionId = (periodId: string): string => `rt-cal-act-${periodId}`;
