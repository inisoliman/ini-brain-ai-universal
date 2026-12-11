import { compareTokenEstimates, measureText, readSavingsHistory, summarizeSavings, recordSavings } from '../../savings/tokenMeter';

export const savingsTools = {
  ini_brain_savings_status: {
    description: 'Show current savings stats.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args: unknown, root: string) => {
      const history = await readSavingsHistory(root);
      const summary = summarizeSavings(history);
      return {
        measurement: 'recorded local estimates; not automatic client usage',
        totalTokensSaved: summary.totalTokensSaved,
        totalCostSavedUsd: summary.totalCostSavedUsd,
        byMode: summary.byMode,
      };
    },
  },
  ini_brain_measure_tokens: {
    description: 'Count tokens for a given text.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    handler: async (args: { text: string }) => measureText(args.text),
  },
  ini_brain_compare_tokens: {
    description: 'Compare two supplied texts with the same local estimate. This measures text-size reduction, not a universal model claim.',
    inputSchema: {
      type: 'object',
      properties: {
        baselineText: { type: 'string' },
        optimizedText: { type: 'string' },
      },
      required: ['baselineText', 'optimizedText'],
    },
    handler: async (args: { baselineText: string; optimizedText: string }) =>
      compareTokenEstimates(args.baselineText, args.optimizedText),
  },
  ini_brain_record_comparison: {
    description: 'Explicitly record a local estimate comparing two supplied texts. Does not claim measured client usage. Supply current USD price per 1K tokens to estimate cost.',
    inputSchema: { type: 'object', properties: { baselineText: { type: 'string' }, optimizedText: { type: 'string' }, mode: { type: 'string' }, costPer1K: { type: 'number', minimum: 0 } }, required: ['baselineText', 'optimizedText', 'mode'] },
    handler: async (args: { baselineText: string; optimizedText: string; mode: string; costPer1K?: number }, root: string) => {
      if (!args.mode?.trim()) throw new Error('Comparison mode is required.');
      const comparison = compareTokenEstimates(args.baselineText, args.optimizedText);
      await recordSavings(root, { date: new Date().toISOString().slice(0, 10), mode: args.mode, tokensSaved: comparison.estimatedTokensSaved, costSavedUsd: comparison.estimatedTokensSaved / 1000 * (args.costPer1K ?? 0) });
      return { ...comparison, recorded: true, estimated: true };
    }
  }
};
