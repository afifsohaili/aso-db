<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Button as UiButton } from '~/components/ui/button'
import { Checkbox as UiCheckbox } from '~/components/ui/checkbox'
import {
  Dialog as UiDialog,
  DialogContent as UiDialogContent,
  DialogDescription as UiDialogDescription,
  DialogFooter as UiDialogFooter,
  DialogHeader as UiDialogHeader,
  DialogTitle as UiDialogTitle,
} from '~/components/ui/dialog'
import { Input as UiInput } from '~/components/ui/input'
import { Label as UiLabel } from '~/components/ui/label'
import { Textarea as UiTextarea } from '~/components/ui/textarea'
import type { ColumnInfo, TableStructure } from '~/shared/types/table'

interface Props {
  modelValue: boolean
  record: Record<string, unknown>
  columns: string[]
  schema: string
  tableName: string
  structure: TableStructure
  joinedStructures?: Record<string, TableStructure>
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  'apply': [payload: { changes: Record<string, unknown>, originalValues: Record<string, unknown> }]
  'cancel': []
}>()

const { t } = useI18n()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const formValues = ref<Record<string, unknown>>({})
const nullFlags = ref<Record<string, boolean>>({})
const jsonErrors = ref<Record<string, string>>({})

interface ParsedColumn {
  tableName: string
  columnName: string
  sourceKey: string
}

function parseColumnName(column: string): ParsedColumn {
  const dotIndex = column.indexOf('.')
  if (dotIndex === -1) {
    return {
      tableName: props.tableName,
      columnName: column,
      sourceKey: `${props.schema}.${props.tableName}`,
    }
  }
  const tableName = column.slice(0, dotIndex)
  const columnName = column.slice(dotIndex + 1)
  return {
    tableName,
    columnName,
    sourceKey: `${props.schema}.${tableName}`,
  }
}

function getColumnInfo(column: string): ColumnInfo | undefined {
  const { sourceKey, columnName } = parseColumnName(column)
  const structure = sourceKey === `${props.schema}.${props.tableName}`
    ? props.structure
    : props.joinedStructures?.[sourceKey]
  return structure?.columns.find(c => c.name === columnName)
}

function isReadOnly(column: string): boolean {
  const info = getColumnInfo(column)
  if (!info) return false
  return info.isPrimaryKey || info.isGenerated || info.generatedAlways
}

function getJoinedTablePrimaryKeyColumn(tableName: string): ColumnInfo | undefined {
  const sourceKey = `${props.schema}.${tableName}`
  const structure = tableName === props.tableName
    ? props.structure
    : props.joinedStructures?.[sourceKey]
  return structure?.columns.find(c => c.isPrimaryKey)
}

function isMissingJoinedRecord(tableName: string): boolean {
  if (tableName === props.tableName) return false
  const pk = getJoinedTablePrimaryKeyColumn(tableName)
  if (!pk) return false
  const key = `${tableName}.${pk.name}`
  return props.record[key] === null
}

function isColumnDisabled(column: string): boolean {
  return isMissingJoinedRecord(parseColumnName(column).tableName)
}

function getInputType(column: string): 'text' | 'number' | 'boolean' | 'json' {
  const info = getColumnInfo(column)
  const type = info?.type.toLowerCase() || ''
  if (type === 'boolean' || type === 'bool') return 'boolean'
  if (['int', 'int2', 'int4', 'int8', 'float', 'float4', 'float8', 'numeric', 'decimal'].includes(type)) return 'number'
  if (type === 'json' || type === 'jsonb') return 'json'
  return 'text'
}

function displayValue(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

function resetForm() {
  const values: Record<string, unknown> = {}
  const flags: Record<string, boolean> = {}
  for (const column of props.columns) {
    const info = getColumnInfo(column)
    const value = props.record[column]
    values[column] = value
    flags[column] = !!info?.nullable && value === null
  }
  formValues.value = values
  nullFlags.value = flags
  jsonErrors.value = {}
}

watch(() => props.record, resetForm, { immediate: true })
watch(() => props.columns, resetForm, { immediate: true })

function updateValue(column: string, value: unknown) {
  formValues.value[column] = value
  jsonErrors.value[column] = ''
}

function toggleNull(column: string, checked: boolean) {
  nullFlags.value[column] = checked
  if (checked) {
    formValues.value[column] = null
  }
  else {
    const type = getInputType(column)
    if (type === 'boolean') {
      formValues.value[column] = false
    }
    else {
      formValues.value[column] = ''
    }
  }
}

function handleNumberInput(column: string, raw: string) {
  if (raw === '' || raw === '-') {
    formValues.value[column] = raw
  }
  else {
    const num = Number(raw)
    formValues.value[column] = Number.isNaN(num) ? raw : num
  }
}

function handleJsonBlur(column: string, raw: string) {
  if (nullFlags.value[column]) {
    jsonErrors.value[column] = ''
    return
  }
  if (raw.trim() === '') {
    jsonErrors.value[column] = ''
    return
  }
  try {
    JSON.parse(raw)
    jsonErrors.value[column] = ''
  }
  catch {
    jsonErrors.value[column] = t('editRowDialog.invalidJson', 'Invalid JSON')
  }
}

const groupedColumns = computed(() => {
  const groups = new Map<string, string[]>()
  for (const column of props.columns) {
    const { tableName } = parseColumnName(column)
    if (!groups.has(tableName)) groups.set(tableName, [])
    groups.get(tableName)!.push(column)
  }
  return groups
})

const hasJoins = computed(() => groupedColumns.value.size > 1)

function inputValue(column: string): string {
  if (nullFlags.value[column]) return ''
  const value = formValues.value[column]
  if (value === null || value === undefined) return ''
  const type = getInputType(column)
  if (type === 'json') {
    if (typeof value === 'string') return value
    return JSON.stringify(value, null, 2)
  }
  return String(value)
}

function onApply() {
  const changes: Record<string, unknown> = {}
  const originalValues: Record<string, unknown> = {}

  for (const column of props.columns) {
    if (isReadOnly(column)) continue

    let current = formValues.value[column]

    if (getInputType(column) === 'json' && !nullFlags.value[column]) {
      const raw = inputValue(column)
      if (raw.trim() === '') {
        jsonErrors.value[column] = t('editRowDialog.invalidJson', 'Invalid JSON')
        return
      }
      try {
        current = JSON.parse(raw)
      }
      catch {
        jsonErrors.value[column] = t('editRowDialog.invalidJson', 'Invalid JSON')
        return
      }
    }

    const original = props.record[column]
    if (JSON.stringify(current) !== JSON.stringify(original)) {
      changes[column] = current
      originalValues[column] = original
    }
  }
  emit('apply', { changes, originalValues })
}

function onCancel() {
  emit('cancel')
  isOpen.value = false
}
</script>

<template>
  <UiDialog v-model:open="isOpen">
    <UiDialogContent class="max-w-2xl max-h-[90vh] overflow-y-auto">
      <UiDialogHeader>
        <UiDialogTitle>{{ t('editRowDialog.title', 'Edit row') }}</UiDialogTitle>
        <UiDialogDescription class="sr-only">
          {{ t('editRowDialog.title', 'Edit row') }}
        </UiDialogDescription>
      </UiDialogHeader>

      <div class="space-y-6">
        <div v-for="[groupName, groupColumns] in groupedColumns" :key="groupName">
          <h3
            v-if="hasJoins"
            class="text-sm font-semibold text-muted-foreground mb-3"
          >
            {{ groupName }}
          </h3>

          <p
            v-if="isMissingJoinedRecord(groupName)"
            class="text-sm text-muted-foreground italic mb-3"
          >
            {{ t('editRowDialog.noRelatedRecord', 'No related record exists for this row') }}
          </p>

          <div class="space-y-4">
            <div
              v-for="column in groupColumns"
              :key="column"
              class="grid grid-cols-3 gap-4 items-start"
              :data-column="column"
            >
              <div class="col-span-1">
                <UiLabel :for="`edit-row-${column}`">{{ column }}</UiLabel>
                <p
                  v-if="getColumnInfo(column)"
                  class="text-xs text-muted-foreground mt-0.5"
                >
                  {{ getColumnInfo(column)!.type }}<span v-if="getColumnInfo(column)!.nullable">?</span>
                </p>
              </div>

              <div class="col-span-2">
                <template v-if="isReadOnly(column)">
                  <span class="text-sm font-mono break-all">{{ displayValue(record[column]) }}</span>
                </template>

                <template v-else>
                  <UiInput
                    v-if="getInputType(column) === 'text' || getInputType(column) === 'number'"
                    :id="`edit-row-${column}`"
                    :data-testid="`edit-row-input-${column}`"
                    :type="getInputType(column) === 'number' ? 'number' : 'text'"
                    :model-value="inputValue(column)"
                    :disabled="isColumnDisabled(column) || nullFlags[column]"
                    @update:model-value="(val) => getInputType(column) === 'number'
                      ? handleNumberInput(column, String(val))
                      : updateValue(column, val)"
                  />

                  <UiTextarea
                    v-else-if="getInputType(column) === 'json'"
                    :id="`edit-row-${column}`"
                    :data-testid="`edit-row-input-${column}`"
                    :model-value="inputValue(column)"
                    :disabled="isColumnDisabled(column) || nullFlags[column]"
                    @update:model-value="(val) => updateValue(column, val)"
                    @blur="handleJsonBlur(column, inputValue(column))"
                  />

                  <UiCheckbox
                    v-else-if="getInputType(column) === 'boolean'"
                    :id="`edit-row-${column}`"
                    :data-testid="`edit-row-checkbox-${column}`"
                    :model-value="!!formValues[column]"
                    :disabled="isColumnDisabled(column) || nullFlags[column]"
                    @update:model-value="(val) => updateValue(column, val)"
                  />

                  <p
                    v-if="jsonErrors[column]"
                    class="text-xs text-destructive mt-1"
                  >
                    {{ jsonErrors[column] }}
                  </p>
                </template>

                <div
                  v-if="getColumnInfo(column)?.nullable && !isReadOnly(column)"
                  class="flex items-center gap-2 mt-2"
                >
                  <UiCheckbox
                    :id="`edit-row-null-${column}`"
                    :data-testid="`edit-row-null-${column}`"
                    :model-value="nullFlags[column]"
                    :disabled="isColumnDisabled(column)"
                    @update:model-value="(val) => toggleNull(column, val as boolean)"
                  />
                  <UiLabel :for="`edit-row-null-${column}`" class="text-xs font-normal">
                    {{ t('editRowDialog.setToNull', 'Set to null') }}
                  </UiLabel>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <UiDialogFooter>
        <UiButton
          variant="outline"
          data-testid="edit-row-cancel"
          @click="onCancel"
        >
          {{ t('editRowDialog.cancel', 'Cancel') }}
        </UiButton>
        <UiButton
          data-testid="edit-row-apply"
          @click="onApply"
        >
          {{ t('editRowDialog.applyChanges', 'Apply Changes') }}
        </UiButton>
      </UiDialogFooter>
    </UiDialogContent>
  </UiDialog>
</template>
