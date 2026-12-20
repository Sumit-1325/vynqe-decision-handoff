import { z } from 'zod';
import { postOnce } from './session';

export function retryAction(id: string) {
  return postOnce(`/actions/${z.uuid().parse(id)}/retry`, {});
}
