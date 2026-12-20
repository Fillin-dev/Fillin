import { snippetRepository } from '../storage/repository';
import { mediaAssets } from '../services/media';
import { prepareMediaInWorker } from '../media/prepareMediaClient';
import { RecoveryService } from './RecoveryService';
export const recoveryService = new RecoveryService(
  snippetRepository,
  mediaAssets,
  undefined,
  prepareMediaInWorker,
);
