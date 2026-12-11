import { readWorkLocation, saveWorkLocation } from '../../core/workLocations';

export const workLocationTools = {
  ini_brain_work_location_get: {
    description: 'Resume the last work/test directory for this verified project and explicit sessionId. A remembered path never grants write permission or selects another project.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
    handler: (args: { sessionId: string }, root: string) => readWorkLocation(root, args.sessionId)
  },
  ini_brain_work_location_save: {
    description: 'Remember an existing absolute working/test directory and purpose under this project and sessionId. Supports external test directories without changing project identity or granting permissions.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, directory: { type: 'string' }, purpose: { type: 'string' } }, required: ['sessionId', 'directory', 'purpose'] },
    handler: (args: { sessionId: string; directory: string; purpose: string }, root: string) => saveWorkLocation(root, args)
  }
};
