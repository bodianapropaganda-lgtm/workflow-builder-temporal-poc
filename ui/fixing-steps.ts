import { NodeType, sharedProperties, type PaletteItem, type UISchema } from '@workflowbuilder/sdk';

export function operation(type: string, label: string, description: string, fields: Record<string, string>): PaletteItem {
  const keys = Object.keys(fields);
  const elements: UISchema[] = Object.entries({ label: 'Название шага', ...fields }).map(([key, title]) => ({
    type: 'Text',
    scope: '#/properties/' + key,
    label: title,
  }));
  return {
    type, label, description,
    icon: 'Lightning',
    accent: 'green',
    templateType: NodeType.Node,
    schema: {
      type: 'object',
      properties: { ...sharedProperties, ...Object.fromEntries(keys.map(k => [k, { type: 'string' as const }])) },
    },
    defaultPropertiesData: { label, description, ...Object.fromEntries(keys.map(k => [k, ''])) },
    uischema: { type: 'VerticalLayout', elements },
  };
}

function counters(type: string, label: string, description: string, fields: Record<string, string>): PaletteItem {
  return {
    ...operation(type, label, description, fields),
    outputSchema: { type: 'default', bySourceHandleType: { settled: {
      type: 'object', properties: {
        open: { type: 'number', title: 'В работе' },
        failed: { type: 'number', title: 'С ошибкой' },
        total: { type: 'number', title: 'Всего' },
        polls: { type: 'number', title: 'Проверок' },
        route: { type: 'string', title: 'Результат', description: 'WAIT, FAILED, COMPLETED или TIMEOUT' },
      },
    } } },
  };
}

export const fixingSteps = [
  operation('fx/validate', 'Проверить ставку', 'Индекс, дата и ставка', {
    rateIndex: 'Индекс', fixingDate: 'Дата (ГГГГ-ММ-ДД)', rate: 'Ставка, %',
  }),
  operation('fx/fanout', 'Запустить сделки', 'Две задачи FIXING_TRADE', {}),
  counters('fx/once', 'Статусы сделок', 'Один запрос childrenStatus', {
    maxIterations: 'Лимит цикла (1–100, по умолчанию 12)',
  }),
  operation('fx/done', 'Закрыть успешно', 'finalizeRoot · COMPLETED', {}),
  operation('fx/fail', 'Ошибка сделок', 'finalizeRoot · FAILED', {}),
  operation('fx/timeout', 'Лимит ожидания', 'Передать на проверку · TIMEOUT', {}),
];
