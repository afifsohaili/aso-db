import { ref } from 'vue'

const messages = {
  en: {
    'editRowDialog.title': 'Edit row',
    'editRowDialog.applyChanges': 'Apply Changes',
    'editRowDialog.cancel': 'Cancel',
    'editRowDialog.setToNull': 'Set to null',
    'editRowDialog.noRelatedRecord': 'No related record exists for this row',
    'editRowDialog.invalidJson': 'Invalid JSON',
  },
}

export function useI18n() {
  const locale = ref('en')
  return {
    locale,
    t: (key: string, fallback?: string) => {
      return (messages[locale.value as keyof typeof messages]?.[key as keyof typeof messages.en]) || fallback || key
    },
  }
}
