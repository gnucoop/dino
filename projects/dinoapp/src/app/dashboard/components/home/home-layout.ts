import {DashboardWidgetId} from 'src/environments/environment-interface';

/**
 * The blocks drawn stacked in the narrow column beside "Continue".
 */
const SIDE_WIDGETS = new Set<DashboardWidgetId>(['notifications', 'pinned-reports']);

/**
 * One place in the grid: a block, or the side column with its blocks.
 */
export type DashboardSlot = DashboardWidgetId | {side: DashboardWidgetId[]};

/**
 * Places the blocks in the grid. The side blocks are gathered in one column,
 * where the first of them is listed, so they stack under each other instead of
 * each taking a grid row of its own.
 * @param widgets The blocks, in the configured order
 */
export function layoutWidgets(widgets: DashboardWidgetId[]): DashboardSlot[] {
  const side = widgets.filter(id => SIDE_WIDGETS.has(id));
  const slots: DashboardSlot[] = [];
  for (const id of widgets) {
    if (!SIDE_WIDGETS.has(id)) {
      slots.push(id);
    } else if (id === side[0]) {
      slots.push({side});
    }
  }
  return slots;
}
