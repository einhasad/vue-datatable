<template>
  <Grid
    :data-provider="customColumnsProvider"
    :columns="customColumnsColumns"
  />
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column } from '@einhasad-vue/datatable-vue'

const tasks = [
  { id: 1, title: 'Update documentation', priority: 'high', status: 'completed', progress: 100 },
  { id: 2, title: 'Fix login bug', priority: 'critical', status: 'in_progress', progress: 75 },
  { id: 3, title: 'Add dark mode', priority: 'medium', status: 'in_progress', progress: 40 },
  { id: 4, title: 'Optimize performance', priority: 'low', status: 'pending', progress: 0 },
  { id: 5, title: 'Write tests', priority: 'high', status: 'in_progress', progress: 60 }
]

const customColumnsProvider = new ArrayDataProvider({
  items: tasks
})

const PRIORITY_COLORS: Record<string, string> = {
  critical: '#c53030',
  high: '#c05621',
  medium: '#975a16',
  low: '#276749'
}

function getPriorityColor(priority: string): string {
  return PRIORITY_COLORS[priority] ?? '#4a5568'
}

const customColumnsColumns: Column[] = [
  { key: 'id', label: 'ID' },
  {
    key: 'title',
    label: 'Task',
    footerComponent: (rows) => ({ is: 'strong', content: `${rows.length} tasks` })
  },
  {
    key: 'priority',
    label: 'Priority',
    component: (row) => ({
      is: 'span',
      props: {
        style: {
          padding: '0.25rem 0.5rem',
          borderRadius: '0.25rem',
          fontSize: '0.875rem',
          fontWeight: 'bold',
          background: getPriorityColor(row.priority),
          color: 'white'
        }
      },
      content: row.priority.toUpperCase()
    })
  },
  {
    key: 'status',
    label: 'Status',
    value: (row) => row.status.replace('_', ' ').toUpperCase()
  },
  {
    key: 'progress',
    label: 'Progress',
    component: (row) => ({
      is: 'div',
      props: { style: { width: '100%' } },
      children: [
        {
          is: 'div',
          props: {
            style: {
              width: '100%',
              height: '20px',
              background: '#e2e8f0',
              borderRadius: '10px',
              overflow: 'hidden'
            }
          },
          children: [
            {
              is: 'div',
              props: {
                style: {
                  width: row.progress + '%',
                  height: '100%',
                  background: '#667eea',
                  transition: 'width 0.3s'
                }
              }
            }
          ]
        },
        {
          is: 'span',
          props: {
            style: {
              fontSize: '0.75rem',
              color: '#4a5568',
              marginTop: '0.25rem',
              display: 'block'
            }
          },
          content: row.progress + '%'
        }
      ]
    }),
    footerComponent: (rows) => ({
      is: 'strong',
      content: `Average ${Math.round(rows.reduce((sum, row) => sum + row.progress, 0) / Math.max(rows.length, 1))}%`
    })
  }
]
</script>
