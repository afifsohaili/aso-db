<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '~/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import FilterIcon from '~icons/lucide/filter'
import type { FilterClause, FilterOperator } from '~/shared/types/table'

interface Props {
  column: string
  columnType?: string
  filter?: FilterClause
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'apply-filter': [filter: FilterClause]
  'clear-filter': [column: string]
}>()

const isOpen = ref(false)

// Determine available operators based on column type
const operators = computed(() => {
  const type = (props.columnType || 'text').toLowerCase()

  if (type.includes('bool')) {
    return [
      { value: 'is_true' as FilterOperator, label: 'Is true' },
      { value: 'is_false' as FilterOperator, label: 'Is false' },
      { value: 'is_null' as FilterOperator, label: 'Is null' },
      { value: 'is_not_null' as FilterOperator, label: 'Is not null' },
    ]
  }

  if (type.includes('int') || type.includes('float') || type.includes('decimal') || type.includes('numeric') || type.includes('real') || type.includes('double')) {
    return [
      { value: 'eq' as FilterOperator, label: 'Equals' },
      { value: 'gt' as FilterOperator, label: 'Greater than' },
      { value: 'lt' as FilterOperator, label: 'Less than' },
      { value: 'gte' as FilterOperator, label: 'Greater than or equal' },
      { value: 'lte' as FilterOperator, label: 'Less than or equal' },
      { value: 'is_null' as FilterOperator, label: 'Is null' },
      { value: 'is_not_null' as FilterOperator, label: 'Is not null' },
    ]
  }

  if (type.includes('timestamp') || type.includes('date') || type.includes('time')) {
    return [
      { value: 'eq' as FilterOperator, label: 'Equals' },
      { value: 'gt' as FilterOperator, label: 'After' },
      { value: 'lt' as FilterOperator, label: 'Before' },
      { value: 'gte' as FilterOperator, label: 'On or after' },
      { value: 'lte' as FilterOperator, label: 'On or before' },
      { value: 'is_null' as FilterOperator, label: 'Is null' },
      { value: 'is_not_null' as FilterOperator, label: 'Is not null' },
    ]
  }

  // Default: text/varchar/char/text types
  return [
    { value: 'eq' as FilterOperator, label: 'Equals' },
    { value: 'contains' as FilterOperator, label: 'Contains' },
    { value: 'starts_with' as FilterOperator, label: 'Starts with' },
    { value: 'ends_with' as FilterOperator, label: 'Ends with' },
    { value: 'is_null' as FilterOperator, label: 'Is null' },
    { value: 'is_not_null' as FilterOperator, label: 'Is not null' },
  ]
})

const selectedOperator = ref<FilterOperator | undefined>(props.filter?.operator)
const filterValue = ref(props.filter?.value || '')

// Reset local state when popover opens
watch(isOpen, (open) => {
  if (open) {
    selectedOperator.value = props.filter?.operator
    filterValue.value = props.filter?.value || ''
  }
})

const needsValue = computed(() => {
  const noValueOps: FilterOperator[] = ['is_null', 'is_not_null', 'is_true', 'is_false']
  return selectedOperator.value ? !noValueOps.includes(selectedOperator.value) : true
})

const canApply = computed(() => {
  if (!selectedOperator.value) return false
  if (needsValue.value && !filterValue.value) return false
  return true
})

const hasActiveFilter = computed(() => !!props.filter)

function applyFilter() {
  if (!canApply.value) return

  emit('apply-filter', {
    column: props.column,
    operator: selectedOperator.value!,
    ...(needsValue.value ? { value: filterValue.value } : {}),
  })
  isOpen.value = false
}

function clearFilter() {
  emit('clear-filter', props.column)
  isOpen.value = false
}
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        variant="ghost"
        size="icon"
        class="h-5 w-5 ml-1"
        :class="hasActiveFilter ? 'text-primary' : 'text-muted-foreground'"
        data-testid="column-filter-button"
        @click.stop
      >
        <FilterIcon class="h-3 w-3" />
      </Button>
    </PopoverTrigger>
    <PopoverContent
      class="w-64 p-3"
      align="start"
      data-testid="column-filter-popover"
      @click.stop
    >
      <div class="space-y-3">
        <div class="text-sm font-medium">
          Filter: {{ column }}
        </div>

        <Select v-model="selectedOperator">
          <SelectTrigger class="w-full">
            <SelectValue placeholder="Select operator" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="op in operators"
              :key="op.value"
              :value="op.value"
            >
              {{ op.label }}
            </SelectItem>
          </SelectContent>
        </Select>

        <Input
          v-if="needsValue"
          v-model="filterValue"
          placeholder="Enter value..."
          class="w-full"
          @keydown.enter="applyFilter"
        />

        <div class="flex gap-2 justify-end">
          <Button
            v-if="hasActiveFilter"
            variant="ghost"
            size="sm"
            @click="clearFilter"
          >
            Clear
          </Button>
          <Button
            size="sm"
            :disabled="!canApply"
            @click="applyFilter"
          >
            Apply
          </Button>
        </div>
      </div>
    </PopoverContent>
  </Popover>
</template>
