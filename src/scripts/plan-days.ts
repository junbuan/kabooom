import { dayHeadings, hasDayHeadings, planWithDays } from '../lib/plan-days';

/**
 * On the event form, a trip over several days is offered a heading for each day in its plan ("Day 1 · Fri, 4 Dec"): a button that
 * appears once the start and end dates span two to fourteen days, and goes once the plan has them. It only types into the plan box;
 * without scripts there is no button, and the plan is typed by hand as before.
 */
export function initPlanDays(root: ParentNode = document): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-plan-days]')) {
    if (button.dataset.planDaysReady !== undefined) continue;
    button.dataset.planDaysReady = '';
    const form = button.closest('form');
    const start = form?.querySelector<HTMLInputElement>('input[name="startDate"]');
    const end = form?.querySelector<HTMLInputElement>('input[name="endDate"]');
    const plan = form?.querySelector<HTMLTextAreaElement>('textarea[name="plan"]');
    if (!start || !end || !plan) continue;
    const update = () => { button.hidden = dayHeadings(start.value, end.value) === null || hasDayHeadings(plan.value); };
    for (const field of [start, end]) {
      field.addEventListener('input', update);
      field.addEventListener('change', update);
    }
    plan.addEventListener('input', update);
    button.addEventListener('click', () => {
      const headings = dayHeadings(start.value, end.value);
      if (!headings) return;
      plan.value = planWithDays(plan.value, headings);
      // The cursor goes under the first day, ready to type.
      const at = plan.value.indexOf('\n', plan.value.indexOf('Day 1')) + 1;
      plan.focus();
      plan.setSelectionRange(at, at);
      plan.dispatchEvent(new Event('input', { bubbles: true }));
      update();
    });
    update();
  }
}
