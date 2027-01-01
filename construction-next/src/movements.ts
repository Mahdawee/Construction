import { MOVEMENT_LABEL } from '../shared/movements';

/**
 * The movement's reading word for a reader in their own language. The table itself lives in
 * `shared/movements.ts` so the server's exported sheets name the same sources the screen does.
 */
export { MOVEMENT_LABEL };
export const movementLabel = (source: unknown, tt: (dari: string) => string) =>
  tt(MOVEMENT_LABEL[String(source)] ?? String(source ?? ''));
