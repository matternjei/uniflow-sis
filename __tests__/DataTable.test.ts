import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import DataTable, { type Column } from '../components/ui/DataTable';

interface Row {
  id: string;
  name: string;
}

const columns: Column<Row>[] = [
  { key: 'id', header: 'ID' },
  { key: 'name', header: 'Name' },
];

describe('DataTable loading state', () => {
  it('renders deterministic skeleton widths', () => {
    const first = renderToString(
      React.createElement(DataTable<Row>, {
        columns,
        data: [],
        loading: true,
        skeletonRows: 3,
      }),
    );
    const second = renderToString(
      React.createElement(DataTable<Row>, {
        columns,
        data: [],
        loading: true,
        skeletonRows: 3,
      }),
    );

    expect(first).toBe(second);
    expect(first).toContain('ID');
    expect(first).toContain('Name');
  });
});
