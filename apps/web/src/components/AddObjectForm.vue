<script setup lang="ts">
import { computed, inject, ref, shallowRef, useId, watch } from 'vue'
import { PSEUDOSTATE_KINDS, elementHas, kindDetails, extendsMetaclass, parseSlot } from '@drillgram/model'
import type { BoxShape, ElementKind, UmlStereotype } from '@drillgram/model'
import { ChevronDownIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import ColumnsField from './ColumnsField.vue'
import FormOptions from './FormOptions.vue'
import MarkdownField from './MarkdownField.vue'
import SysmlFields from './SysmlFields.vue'
import UmlRowsField from './UmlRowsField.vue'
import type { ColumnRow } from './canvas/columns'
import { PSEUDOSTATE_LABEL, constraintProblem } from './canvas/umlForm'
import { CANVAS_STEREOTYPES } from './canvas/types'
import type { OclParser, UmlForm } from './canvas/umlForm'
import type { SysmlForm } from './canvas/sysmlForm'
import { loadOcl } from '@/lib/lazyModel'
import { codeOf, codeTechnology } from './canvas/codeLanguages'
import { KIND_ICON } from './canvas/kinds'
import { boxFormMenu, codePicked, nameProblem, rowsToType, sysmlMade, umlMade } from '@/session/boxFormMenu'
import type { BoxFormAsked, FormField } from '@/session/boxFormMenu'

// What a new object says: its name and what it does; a C4 container or component also its
// technology, a C4 person or software system whether it is ours. Shown in the toolbar, or
// floating where the quick menu was opened. Which fields it asks, in what words and with what to pick from
// is `boxFormMenu`'s; what a kind of UML other than a class diagram's asks beside them stands here.
const props = defineProps<{
  kind: ElementKind
  /** Changing an object that is there, not making a new one. */
  edit?: boolean
  /**
   * Gathered from other workspaces (J99): their names. Its name, description and external are
   * theirs, shown here read-only; the rest (its shape) is this workspace's.
   */
  linked?: string
  /**
   * The classes of the workspace, each with its attributes and those it inherits (J110): what an
   * object can be an instance of, and the slots its class gives it.
   */
  classes?: readonly { name: string; attributes: readonly string[] }[]
  /** The interactions of the workspace by the names of their sequence diagrams (J116): what an interaction overview's node can name. */
  interactions?: readonly { id: string; name: string }[]
  /** The box is on a view in a UML notation (J117): the form asks what it is in UML. */
  umlInUse?: boolean
  /** The box is on a view in SysML's notation (J140): the form asks what it is in SysML. */
  sysmlInUse?: boolean
  /**
   * What a part has from its definition (J152, J172): the part that has it and the definition that
   * says it. Shown read-only, as nothing of it is changed here, with a way to that definition.
   */
  inherited?: BoxFormAsked['inherited']
}>()
const name = defineModel<string>('name', { required: true })
const details = defineModel<{ description: string; technology: string; instances: string; external: boolean; shape: BoxShape | ''; columns: ColumnRow[]; uml: UmlForm; sysml: SysmlForm }>('details', {
  required: true,
})
const emit = defineEmits<{ add: []; cancel: []; openDefinition: [] }>()

// A table says its columns, row by row; there is always a row to type into.
watch(
  () => rowsToType(props.kind, details.value),
  (rows) => {
    if (rows !== details.value.columns) details.value.columns = rows
  },
  { immediate: true },
)

// Code says its language and what it is there, picked from what the language has; both together
// are its technology ("Go struct"). Any other language: the words are written out.
const code = ref(codeOf(details.value.technology))
watch(
  () => code.value.language,
  () => {
    code.value = codePicked(code.value)
  },
)
watch(
  code,
  (now) => {
    if (kindDetails(props.kind).language) details.value.technology = codeTechnology(now.language, now.construct)
  },
  { deep: true, immediate: true },
)

// What it is in UML (J89): any box can be a class, an interface, whatever its kind (a piece of
// code too, J46). Its compartments are written row by row; there is a row to type into. A UML
// classifier is drawn as UML draws it: no outline of its own; a use case is an oval (UML 3/15).
// An actor and a use case show no compartments: a use case diagram has none. What is no
// classifier has none either: a vertex of a state machine (J105) keeps the outline that says what
// it is, a node of an activity (J106) has none of its own.
const uml = computed(() => details.value.uml)
// UML only where it is in use (J117): on a view in a UML notation, or for a box that is UML
// already. Shown once, it stays while the form is open, "Not UML" picked too.
const umlShown = ref(props.umlInUse === true || uml.value.metaclass !== '')
watch(
  () => props.umlInUse === true || uml.value.metaclass !== '',
  (now) => {
    if (now) umlShown.value = true
  },
)
// What it is in SysML v2 (J140): a typed layer of its own beside UML, any box whatever its kind.
// Only where SysML is in use: on a view in its notation, or for a box that is SysML already.
// Shown once, it stays while the form is open. Its compartments are written row by row, as SysML
// writes a feature (`mass : Real`); a usage says its type, a port's conjugated one with `~`.
const sysml = computed(() => details.value.sysml)
const sysmlShown = ref(props.sysmlInUse === true || sysml.value.metaclass !== '')
watch(
  () => props.sysmlInUse === true || sysml.value.metaclass !== '',
  (now) => {
    if (now) sysmlShown.value = true
  },
)
/** What it was when the form opened. */
const sysmlWas = sysml.value.metaclass
/**
 * Whether a kind was picked, or the box starts as one: then its outline is that kind's. The form of a
 * box that is there leaves its outline alone on opening (`was` is undefined then).
 */
const isPicked = (was: string | undefined) => !props.edit || was !== undefined
watch(
  () => sysml.value.metaclass,
  (_, was) => {
    Object.assign(details.value, sysmlMade(props.kind, details.value, isPicked(was)))
  },
  { immediate: true },
)
watch(
  () => uml.value.metaclass,
  (_, was) => {
    Object.assign(details.value, umlMade(props.kind, details.value, isPicked(was)))
  },
  { immediate: true },
)
// An object (J110): the class it is an instance of, typed or picked from the workspace's; its
// slots, a row each. Once its class is one of the workspace's, each of the class's attributes that
// has no slot yet gets a row to fill in: `total = `.
const isObject = computed(() => elementHas(uml.value.metaclass, 'slots'))
watch(
  () => [uml.value.classifier, isObject.value] as const,
  ([classifier, object]) => {
    if (!object) return
    const known = props.classes?.find((c) => c.name === classifier.trim())
    if (!known) return
    const filled = new Set(uml.value.slots.flatMap((line) => parseSlot(line)?.feature ?? []))
    const missing = known.attributes.filter((attribute) => !filled.has(attribute))
    if (missing.length === 0) return
    uml.value.slots = [...uml.value.slots.filter((line) => line.trim() !== ''), ...missing.map((attribute) => `${attribute} = `)]
  },
  { immediate: true },
)

// Stereotypes of the workspace's profiles (UML 15/15): those of a profile applied where the box
// is, that extend its metaclass, offered to apply with a press; the tags of each stereotype it
// has, a field each, its value as typed.
const stereotypes = inject(CANVAS_STEREOTYPES, computed(() => []))
const appliedNames = computed(() => uml.value.stereotypes.split(',').map((name) => name.trim()).filter(Boolean))
const fitting = (stereotype: UmlStereotype) => uml.value.metaclass !== '' && extendsMetaclass(stereotype, uml.value.metaclass)
const offered = computed(() =>
  stereotypes.value
    .filter(({ stereotype, available }) => available && fitting(stereotype) && !appliedNames.value.includes(stereotype.name))
    .map(({ stereotype }) => stereotype.name)
    .filter((name, at, all) => all.indexOf(name) === at),
)
const tagged = computed(() =>
  appliedNames.value.flatMap((name) => {
    const named = stereotypes.value.map(({ stereotype }) => stereotype).filter((stereotype) => stereotype.name === name)
    const stereotype = named.find(fitting) ?? named[0]
    return stereotype && stereotype.tags.length > 0 ? [stereotype] : []
  }),
)
function applyStereotype(name: string) {
  uml.value.stereotypes = [...appliedNames.value, name].join(', ')
}
const tagValue = (stereotype: string, tag: string) => uml.value.taggedValues?.[stereotype]?.[tag] ?? ''
function setTagValue(stereotype: string, tag: string, value: string) {
  const values = (uml.value.taggedValues ??= {})
  values[stereotype] = { ...values[stereotype], [tag]: value }
}

const asked = computed<BoxFormAsked>(() => ({
  kind: props.kind,
  edit: props.edit,
  details: details.value,
  code: code.value,
  linked: props.linked,
  umlShown: umlShown.value,
  sysmlShown: sysmlShown.value,
  sysmlWas,
  inherited: props.inherited,
}))
const menu = computed(() => boxFormMenu(asked.value))
const title = computed(() => menu.value.title)
/** The fields it asks, by their ids. */
const at = computed<Partial<Record<string, FormField>>>(() => Object.fromEntries(menu.value.fields.map((field) => [field.id, field])))

/** A compartment's rows as their field shows them. */
const compartment = ({ label, row = '', hint = '' }: FormField) => ({ label, row, placeholder: hint })

// How it looks waits under "Style", as on a line's form (J127). Open where a look was picked.
const styled = computed(() => menu.value.fields.some((field) => field.under === 'Style'))
const styleOpen = ref(menu.value.open.includes('Style'))
const id = useId()

// An OCL constraint (UML 10/15) is a note whose text is its OCL: typed here, and where it does not
// parse said under the field as it is typed (design.md: what is wrong with a field stands at it).
// It is kept as typed all the same: a constraint that does not parse is a hint, not a refusal.
const isConstraint = computed(() => uml.value.metaclass === 'Constraint')
// The parser is loaded when the form is a constraint's (J72: the page opens without it), at once,
// before anything is typed; until it answers the field says nothing of it.
const ocl = shallowRef<OclParser>()
watch(isConstraint, (constraint) => {
  if (constraint && !ocl.value) void loadOcl().then((loaded) => (ocl.value = loaded))
}, { immediate: true })
const oclProblem = computed(() => (isConstraint.value && ocl.value ? constraintProblem(uml.value.specification ?? '', ocl.value) : undefined))

// A box needs a name: without one the form stays open and says so at the field, keeping what
// was typed (a note and a constraint go by their text).
const nameMissing = ref<string>()
const titleField = ref<{ $el: HTMLInputElement }>()
watch(name, (now) => {
  if (now.trim() !== '') nameMissing.value = undefined
})
function add() {
  // Nothing of an inherited box is saved: its definition says it (J172).
  if (props.inherited !== undefined) return
  nameMissing.value = nameProblem(asked.value, name.value)
  if (nameMissing.value !== undefined) {
    titleField.value?.$el.focus()
    return
  }
  emit('add')
}
</script>

<template>
  <form
    :aria-label="title"
    class="flex min-h-0 w-80 flex-col gap-2 p-1.5"
    @submit.prevent="add()"
    @keydown.esc.stop="emit('cancel')"
  >
    <p class="flex items-center gap-2 text-sm font-medium">
      <span class="kind-chip grid size-6 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${kind})` }">
        <component :is="KIND_ICON[kind]" class="size-3.5" aria-hidden="true" />
      </span>
      {{ title }}
    </p>
    <!-- What a part has from its definition is shown, not changed (J172): the form said Save and
         the change was refused after the typing, which was lost (the critique of 2026-12-14). -->
    <p v-if="menu.inherited" role="note" class="text-muted-foreground rounded-md border border-dashed px-2 py-1.5 text-xs">{{ menu.inherited.says }}</p>
    <!-- Its fields scroll in the room the form has, under Save and Cancel, which stay in sight (#80). -->
    <fieldset :disabled="inherited !== undefined" class="-m-1.5 flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain border-0 p-1.5">
      <!-- "Title", not "Name": iOS Safari offers a contact for any field called "Name", whatever its
           autocomplete says, and the name of a box is no person's. Each field says its name over it (J127). -->
      <div v-if="at['name']" class="flex flex-col gap-1">
        <label :for="`${id}-title`" class="field-label">{{ at['name'].label }}</label>
        <Input
          :id="`${id}-title`"
          ref="titleField"
          v-model="name"
          v-focus.select
          autocomplete="off"
          class="h-9"
          :readonly="menu.linked?.fixed.includes('name')"
          :aria-invalid="nameMissing ? 'true' : undefined"
          :aria-describedby="nameMissing ? 'title-missing' : undefined"
        />
      </div>
      <p v-if="nameMissing" id="title-missing" class="text-destructive text-xs">{{ nameMissing }}</p>
      <!-- What it is in SysML v2, first after its title and in groups (J176): it decides the fields
           under it, and 43 kinds in one list under "Style" were a long way to a part. Only where
           SysML is in use (J140), as UML (J117). -->
      <div v-if="at['sysml.metaclass']" class="flex items-end gap-2">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <label :for="`${id}-sysml-kind`" class="field-label">{{ at['sysml.metaclass'].label }}</label>
          <select :id="`${id}-sysml-kind`" v-model="sysml.metaclass" :title="at['sysml.metaclass'].title" class="form-select">
            <FormOptions :choices="at['sysml.metaclass'].choices" />
          </select>
        </div>
        <template v-for="flag in (['isAbstract', 'isParallel'] as const)" :key="flag">
          <label v-if="at[`sysml.${flag}`]" class="text-muted-foreground flex h-9 shrink-0 items-center gap-1.5 text-sm">
            <input v-model="sysml[flag]" type="checkbox" class="accent-primary size-4" :aria-label="at[`sysml.${flag}`]!.title" />
            {{ at[`sysml.${flag}`]!.label }}
          </label>
        </template>
      </div>
      <template v-if="isConstraint">
        <!-- Enter makes a new line in OCL too; Ctrl or Cmd with Enter saves. -->
        <textarea
          v-model="uml.specification"
          v-focus.select
          aria-label="Constraint"
          placeholder="inv: self.age >= 0"
          rows="4"
          spellcheck="false"
          autocomplete="off"
          :aria-invalid="oclProblem ? 'true' : undefined"
          :aria-describedby="oclProblem ? 'constraint-problem' : undefined"
          class="border-input bg-background rounded-md border px-2 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 aria-invalid:border-destructive"
          @keydown.enter.ctrl.prevent="add()"
          @keydown.enter.meta.prevent="add()"
          @keydown.esc="emit('cancel')"
        />
        <p v-if="oclProblem" id="constraint-problem" data-testid="constraint-problem" class="text-destructive text-xs">{{ oclProblem }}</p>
      </template>
      <p v-if="menu.linked" class="text-muted-foreground text-xs">{{ menu.linked.says }}</p>
      <!-- Any UML element can have stereotypes; only a classifier has compartments. -->
      <template v-if="at['uml.stereotypes']">
        <input
          v-model="uml.stereotypes"
          :aria-label="at['uml.stereotypes'].label"
          :placeholder="at['uml.stereotypes'].hint"
          autocomplete="off"
          class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2"
        />
        <!-- The stereotypes of the profiles applied here that extend its metaclass (UML 15/15). -->
        <div v-if="offered.length > 0" class="flex flex-wrap gap-1">
          <button
            v-for="name in offered"
            :key="name"
            type="button"
            :aria-label="`Apply «${name}»`"
            :title="`Give it the stereotype «${name}»`"
            class="bg-muted hover:bg-accent rounded-md px-2 py-0.5 text-xs"
            @click="applyStereotype(name)"
          >
            «{{ name }}»
          </button>
        </div>
        <fieldset v-for="stereotype in tagged" :key="stereotype.id" :aria-label="`Tagged values of «${stereotype.name}»`" class="flex flex-col gap-1 rounded-md border px-2 py-1.5">
          <legend class="text-muted-foreground px-1 text-xs">«{{ stereotype.name }}»</legend>
          <label v-for="tag in stereotype.tags" :key="tag.name" class="flex items-center gap-2 text-xs">
            <span class="text-muted-foreground w-20 shrink-0 truncate" :title="tag.name">{{ tag.name }}</span>
            <input
              :value="tagValue(stereotype.name, tag.name)"
              :aria-label="tag.name"
              :placeholder="tag.defaultValue ?? tag.type ?? ''"
              :title="[tag.type, tag.defaultValue !== undefined && `default ${tag.defaultValue}`].filter(Boolean).join(', ')"
              autocomplete="off"
              class="border-input bg-background h-7 min-w-0 flex-1 rounded-md border px-2 text-xs outline-none focus-visible:ring-2"
              @input="setTagValue(stereotype.name, tag.name, ($event.target as HTMLInputElement).value)"
            />
          </label>
        </fieldset>
        <label v-if="elementHas(uml.metaclass, 'applied')" class="text-muted-foreground flex items-center gap-2 text-sm">
          <input v-model="uml.applied" type="checkbox" class="accent-primary size-4" />
          Applied to the workspace
        </label>
        <UmlRowsField v-if="at['uml.literals']" v-model="uml.literals" v-bind="compartment(at['uml.literals'])" @save="add()" />
        <!-- An object (J110): its class, then its slots, a row each. -->
        <template v-if="isObject">
          <input
            v-model="uml.classifier"
            aria-label="Instance of"
            list="uml-classes-of-objects"
            placeholder="Instance of, e.g. Order"
            autocomplete="off"
            class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2"
          />
          <datalist id="uml-classes-of-objects">
            <option v-for="known in classes ?? []" :key="known.name" :value="known.name" />
          </datalist>
          <UmlRowsField v-model="uml.slots" label="Slots" row="Slot" placeholder="total = 42" @save="add()" />
        </template>
        <UmlRowsField v-if="at['uml.attributes']" v-model="uml.attributes" v-bind="compartment(at['uml.attributes'])" @save="add()" />
        <UmlRowsField v-if="at['uml.operations']" v-model="uml.operations" v-bind="compartment(at['uml.operations'])" @save="add()" />
        <!-- A port's or a part's type and multiplicity; the interfaces a component, a class or a port
             provides and requires, by name (J109). -->
        <div v-if="elementHas(uml.metaclass, 'type')" class="flex gap-2">
          <input v-model="uml.type" aria-label="Type" placeholder="Type, e.g. Engine" autocomplete="off" class="border-input bg-background h-8 min-w-0 flex-1 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          <input v-model="uml.multiplicity" aria-label="Multiplicity" placeholder="1..*" autocomplete="off" class="border-input bg-background h-8 w-20 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
        </div>
        <!-- A node of an interaction overview (J116): the interaction it stands for, or a new one made when it is opened. -->
        <select v-if="elementHas(uml.metaclass, 'interaction')" v-model="uml.interaction" aria-label="Interaction" class="form-select h-8">
          <option :value="undefined">A new one, made when it is opened</option>
          <option v-for="known in interactions ?? []" :key="known.id" :value="known.id">{{ known.name }}</option>
        </select>
        <template v-if="at['uml.provided'] && at['uml.required']">
          <input v-model="uml.provided" :aria-label="at['uml.provided'].label" :placeholder="at['uml.provided'].hint" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          <input v-model="uml.required" :aria-label="at['uml.required'].label" :placeholder="at['uml.required'].hint" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
        </template>
      </template>
      <SysmlFields v-if="sysml.metaclass" :form="sysml" :fields="menu.fields" @save="add()" />
      <!-- Markdown; Enter makes a new line here, so Ctrl or Cmd with Enter saves. -->
      <p v-if="linked && at['description']" data-testid="linked-description" class="text-muted-foreground max-h-32 overflow-y-auto rounded-md border px-2 py-1.5 text-sm whitespace-pre-wrap">{{ details.description }}</p>
      <div v-else-if="at['description']" class="flex flex-col gap-1">
        <label :for="`${id}-description`" class="field-label">{{ at['description'].label }}</label>
        <MarkdownField
          :field-id="`${id}-description`"
          v-model="details.description"
          :label="at['description'].label"
          :autofocus="!at['name']"
          :placeholder="at['description'].hint"
          :class="at['columns'] || uml.metaclass || sysml.metaclass ? 'h-20 text-sm' : 'h-32 text-sm'"
          @save="add()"
          @cancel="emit('cancel')"
        />
      </div>
      <ColumnsField v-if="at['columns']" v-model="details.columns" @save="add()" />
      <div v-if="at['language'] && at['construct']" class="flex gap-2">
        <div class="flex w-28 shrink-0 flex-col gap-1">
          <label :for="`${id}-language`" class="field-label">{{ at['language'].label }}</label>
          <select :id="`${id}-language`" v-model="code.language" class="form-select">
            <FormOptions :choices="at['language'].choices" />
          </select>
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <label :for="`${id}-construct`" class="field-label">{{ at['construct'].label }}</label>
          <select v-if="at['construct'].choices" :id="`${id}-construct`" v-model="code.construct" class="form-select">
            <FormOptions :choices="at['construct'].choices" />
          </select>
          <Input v-else :id="`${id}-construct`" v-model="code.construct" :placeholder="at['construct'].hint" class="h-9" />
        </div>
      </div>
      <div v-if="at['technology']" class="flex gap-1.5">
        <div class="flex grow flex-col gap-1">
          <label :for="`${id}-technology`" class="field-label">{{ at['technology'].label }}</label>
          <Input :id="`${id}-technology`" v-model="details.technology" :placeholder="at['technology'].hint" class="h-9" />
        </div>
        <!-- C4's instance count of a deployment node: "1..10" is drawn "x1..10" (J84). -->
        <div v-if="at['instances']" class="flex w-24 flex-col gap-1">
          <label :for="`${id}-instances`" class="field-label">{{ at['instances'].label }}</label>
          <Input :id="`${id}-instances`" v-model="details.instances" :title="at['instances'].title" :placeholder="at['instances'].hint" :maxlength="at['instances'].max" class="h-9" />
        </div>
      </div>
      <label v-if="at['external']" class="text-muted-foreground flex items-center gap-2 text-sm">
        <input v-model="details.external" type="checkbox" class="accent-primary size-4" :disabled="menu.linked?.fixed.includes('external')" />
        {{ at['external'].label }}
      </label>
      <template v-if="styled">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="text-muted-foreground self-start"
          :aria-expanded="styleOpen"
          :aria-controls="`${id}-style`"
          @click="styleOpen = !styleOpen"
        >
          Style
          <ChevronDownIcon data-icon="inline-end" class="transition-transform" :class="{ 'rotate-180': styleOpen }" aria-hidden="true" />
        </Button>
        <div v-if="styleOpen" :id="`${id}-style`" class="flex flex-col gap-2">
          <select v-if="at['shape']" v-model="details.shape" :aria-label="at['shape'].label" class="form-select">
            <FormOptions :choices="at['shape'].choices" />
          </select>
          <!-- What it is in UML: most boxes are no UML element; only where UML is in use (J117). -->
          <div v-if="at['uml.metaclass']" class="flex items-center gap-2">
            <select v-model="uml.metaclass" :aria-label="at['uml.metaclass'].label" :title="at['uml.metaclass'].title" class="form-select min-w-0 flex-1">
              <FormOptions :choices="at['uml.metaclass'].choices" />
            </select>
            <select v-if="uml.metaclass === 'Pseudostate'" v-model="uml.kind" aria-label="Pseudostate kind" class="form-select min-w-0 flex-1">
              <option v-for="kind in PSEUDOSTATE_KINDS" :key="kind" :value="kind">{{ PSEUDOSTATE_LABEL[kind] }}</option>
            </select>
            <label v-if="at['uml.isAbstract']" class="text-muted-foreground flex shrink-0 items-center gap-1.5 text-sm">
              <input v-model="uml.isAbstract" type="checkbox" class="accent-primary size-4" />
              {{ at['uml.isAbstract'].label }}
            </label>
          </div>
        </div>
      </template>
    </fieldset>
    <div v-if="menu.inherited" class="flex justify-end gap-1">
      <Button type="button" variant="ghost" @click="emit('cancel')">Close</Button>
      <Button v-focus type="button" @click="emit('openDefinition')">{{ menu.inherited.opens }}</Button>
    </div>
    <div v-else class="flex justify-end gap-1">
      <Button type="button" variant="ghost" @click="emit('cancel')">Cancel</Button>
      <Button type="submit">{{ edit ? 'Save' : 'Add' }}</Button>
    </div>
  </form>
</template>
