const date = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});
export const received = (value: string) => date.format(new Date(value)) + ' UTC';

export function actionLabel(action: string) {
  if (!/^[A-Z]+(?:_[A-Z]+)+$/.test(action)) return action;
  return action.charAt(0) + action.slice(1).toLowerCase().replaceAll('_', ' ');
}
