// TEMPORARY STUB, owned by M4 (task 2.3). Written by M2 only so that /api/health and
// /api/resources/:id/availability can be built and tested against the 5.3 contract.
// M4: overwrite this whole file with the real net.createConnection implementation.
import { AppError } from '../lib/errors.js';

export async function sendToCore(op, _fields = {}, _opts = {}) {
  throw new AppError('CORE_UNAVAILABLE', 503, `core client not implemented yet (op ${op})`);
}
