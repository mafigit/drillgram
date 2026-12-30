<script setup lang="ts">
import { computed, inject, ref, shallowRef, useId, watch } from 'vue'
import { BOX_SHAPES, PSEUDOSTATE_KINDS, elementHas, kindDetails, extendsMetaclass, isClassifier, isStateVertex, parseSlot, umlShape } from '@drillgram/model'
import type { BoxShape, ElementKind, UmlStereotype } from '@drillgram/model'
import { ChevronDownIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import ColumnsField from './ColumnsField.vue'
import MarkdownField from './MarkdownField.vue'
import UmlRowsField from './UmlRowsField.vue'
import type { ColumnRow } from './canvas/columns'
import { PSEUDOSTATE_LABEL, constraintProblem } from './canvas/umlForm'
import { CANVAS_STEREOTYPES } from './canvas/types'
import type { OclParser, UmlForm } from './canvas/umlForm'
import { SYSML_DIRECTIONS, sysmlElementHas, sysmlShape } from '@drillgram/model'
import { SYSML_LABEL, sysmlFormGroups } from './canvas/sysmlForm'
import type { SysmlForm } from './canvas/sysmlForm'
import { loadOcl } from '@/lib/lazyModel'
import { CODE_LANGUAGES, OTHER_LANGUAGE, codeOf, codeTechnology } from './canvas/codeLanguages'
import { KIND_ICON, KIND_LABEL, UML_METACLASS_GROUPS } from './canvas/kinds'
import { BASIC_SHAPES, NETWORK_SHAPES, SHAPE_ABOUT } from './canvas/shapes'

// What a new object says: its name and what it does; a C4 container or component also its
// technology, a C4 person or software system whether it is ours. Shown in the toolbar, or
// floating where the quick menu was opened.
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
  inherited?: { usage: string; definition?: string }
}>()
const name = defineModel<string>('name', { required: true })
const details = defineModel<{ description: string; technology: string; instances: string; external: boolean; shape: BoxShape | ''; columns: ColumnRow[]; uml: UmlForm; sysml: SysmlForm }>('details', {
  required: true,
})
const emit = defineEmits<{ add: []; cancel: []; openDefinition: [] }>()

// Which details the kind takes is the model's (`kindDetails`), as a native editor asks the core.
const takes = computed(() => kindDetails(props.kind))
const hasTechnology = computed(() => takes.value.technology)
const canBeExternal = computed(() => takes.value.external)
/** A box says its shape: a rectangle, or an outline that says what it is (not a person, not code). */
const hasShape = computed(() => takes.value.shape)
// A table says its columns, row by row; there is always a row to type into.
const isTable = computed(() => hasShape.value && details.value.shape === 'table')
watch(
  isTable,
  (table) => {
    if (table && details.value.columns.length === 0) details.value.columns.push({ name: '', type: '', key: '' })
  },
  { immediate: true },
)

// Code says its language and what it is there, picked from what the language has; both together
// are its technology ("Go struct"). Any other language: the words are written out.
const isCode = computed(() => takes.value.language)
const code = ref(codeOf(details.value.technology))
const constructs = computed(() => CODE_LANGUAGES.find((language) => language.name === code.value.language)?.constructs ?? [])
watch(
  () => code.value.language,
  () => {
    // Another language has other things: take its most usual one, unless it has the same word.
    if (constructs.value.length > 0 && !constructs.value.includes(code.value.construct)) code.value.construct = constructs.value[0]!
  },
)
watch(
  code,
  (now) => {
    if (isCode.value) details.value.technology = codeTechnology(now.language, now.construct)
  },
  { deep: true, immediate: true },
)

/** A sticky note is its text alone (J69): no title, no shape to pick. A constraint or a class drawn as one is what it is in UML or SysML. */
const isNote = computed(() => details.value.shape === 'stickyNote' && details.value.uml.metaclass === '' && details.value.sysml.metaclass === '')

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
/** What it can be made, with what it was when the form opened. */
const sysmlGroups = sysmlFormGroups(sysml.value.metaclass)
/**
 * Whether a kind was picked, or the box starts as one: then its outline is that kind's. The form of a
 * box that is there leaves its outline alone on opening (`was` is undefined then).
 */
const isPicked = (was: string | undefined) => !props.edit || was !== undefined
const sysmlHas = (part: Parameters<typeof sysmlElementHas>[1]) => sysmlElementHas(sysml.value.metaclass, part)
watch(
  () => sysml.value.metaclass,
  (metaclass, was) => {
    if (metaclass === '') return
    // A package is a folder; a definition and a usage are told apart by their corners.
    if (isPicked(was)) details.value.shape = hasShape.value ? (sysmlShape({ metaclass }) ?? '') : ''
    if (sysmlHas('attributes') && sysml.value.attributes.length === 0) sysml.value.attributes.push('')
    if (sysmlHas('ports') && sysml.value.ports.length === 0) sysml.value.ports.push('')
    if (sysmlHas('require') && sysml.value.require.length === 0) sysml.value.require.push('')
    if (sysmlHas('parameters') && sysml.value.parameters.length === 0) sysml.value.parameters.push('')
  },
  { immediate: true },
)
// A metaclass a stereotype extends (UML 15/15) is its name alone.
const compartments = computed(() => isClassifier(uml.value.metaclass) && uml.value.metaclass !== 'Actor' && uml.value.metaclass !== 'UseCase' && uml.value.metaclass !== 'Metaclass')
watch(
  () => uml.value.metaclass,
  (metaclass, was) => {
    if (metaclass === '' || isStateVertex(metaclass)) return
    // A use case is an oval (UML 3/15); a node a 3D box, a package and a profile a folder (J110, J111).
    if (isPicked(was)) details.value.shape = hasShape.value ? ((metaclass === 'UseCase' ? 'circle' : umlShape({ metaclass })) ?? '') : ''
    // A new profile is applied to the workspace: its stereotypes are offered on every box.
    if (elementHas(metaclass, 'applied') && uml.value.applied === undefined) uml.value.applied = true
    if (!compartments.value) return
    if (metaclass === 'Enumeration' && uml.value.literals.length === 0) uml.value.literals.push('')
    if (uml.value.attributes.length === 0) uml.value.attributes.push('')
    if (uml.value.operations.length === 0) uml.value.operations.push('')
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

// A SysML box says what it is in SysML, "Edit part def", not "Edit box" (J176).
const title = computed(() => `${props.edit ? 'Edit' : 'New'} ${isNote.value ? 'sticky note' : sysml.value.metaclass ? SYSML_LABEL[sysml.value.metaclass].toLowerCase() : KIND_LABEL[props.kind].toLowerCase()}`)

// How it looks waits under "Style", as on a line's form (J127): a Tab from the title goes on to
// what it does, never into a list that takes the next letters. Open where a look was picked.
const shapeShown = computed(() => hasShape.value && !isNote.value && !uml.value.metaclass && !sysml.value.metaclass)
const umlRowShown = computed(() => !isNote.value && umlShown.value)
const sysmlRowShown = computed(() => !isNote.value && sysmlShown.value)
const styleOpen = ref(details.value.shape !== '' || uml.value.metaclass !== '')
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
const nameMissing = ref(false)
const titleField = ref<{ $el: HTMLInputElement }>()
watch(name, (now) => {
  if (now.trim() !== '') nameMissing.value = false
})
function add() {
  // Nothing of an inherited box is saved: its definition says it (J172).
  if (props.inherited !== undefined) return
  if (!props.edit && !isNote.value && !isConstraint.value && props.linked === undefined && name.value.trim() === '') {
    nameMissing.value = true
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
    <p v-if="inherited" role="note" class="text-muted-foreground rounded-md border border-dashed px-2 py-1.5 text-xs">
      "{{ inherited.usage }}" has this from its definition{{ inherited.definition ? ` "${inherited.definition}"` : '' }}: change it there.
    </p>
    <!-- Its fields scroll in the room the form has, under Save and Cancel, which stay in sight (#80). -->
    <fieldset :disabled="inherited !== undefined" class="-m-1.5 flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain border-0 p-1.5">
      <!-- "Title", not "Name": iOS Safari offers a contact for any field called "Name", whatever its
           autocomplete says, and the name of a box is no person's. Each field says its name over it (J127). -->
      <div v-if="!isNote" class="flex flex-col gap-1">
        <label :for="`${id}-title`" class="field-label">Title</label>
        <Input
          :id="`${id}-title`"
          ref="titleField"
          v-model="name"
          v-focus.select
          autocomplete="off"
          class="h-9"
          :readonly="linked !== undefined"
          :aria-invalid="nameMissing ? 'true' : undefined"
          :aria-describedby="nameMissing ? 'title-missing' : undefined"
        />
      </div>
      <p v-if="nameMissing" id="title-missing" class="text-destructive text-xs">Give it a name.</p>
      <!-- What it is in SysML v2, first after its title and in groups (J176): it decides the fields
           under it, and 43 kinds in one list under "Style" were a long way to a part. Only where
           SysML is in use (J140), as UML (J117). -->
      <div v-if="sysmlRowShown" class="flex items-end gap-2">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <label :for="`${id}-sysml-kind`" class="field-label">SysML kind</label>
          <select :id="`${id}-sysml-kind`" v-model="sysml.metaclass" title="What it is in SysML v2" class="form-select">
            <option value="">None</option>
            <optgroup v-for="group in sysmlGroups" :key="group.label" :label="group.label">
              <option v-for="one in group.metaclasses" :key="one" :value="one">{{ SYSML_LABEL[one] }}</option>
            </optgroup>
          </select>
        </div>
        <label v-if="sysmlHas('isAbstract')" class="text-muted-foreground flex h-9 shrink-0 items-center gap-1.5 text-sm">
          <input v-model="sysml.isAbstract" type="checkbox" class="accent-primary size-4" aria-label="SysML abstract" />
          Abstract
        </label>
        <label v-if="sysmlHas('isParallel')" class="text-muted-foreground flex h-9 shrink-0 items-center gap-1.5 text-sm">
          <input v-model="sysml.isParallel" type="checkbox" class="accent-primary size-4" aria-label="SysML parallel" />
          Parallel
        </label>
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
      <p v-if="linked" class="text-muted-foreground text-xs">From {{ linked }}: change its name and description there. "Update from sources" on the Overview brings them here.</p>
      <!-- Any UML element can have stereotypes; only a classifier has compartments. -->
      <template v-if="uml.metaclass">
        <input
          v-model="uml.stereotypes"
          aria-label="Stereotypes"
          placeholder="Stereotypes, e.g. entity, remote"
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
        <UmlRowsField v-if="uml.metaclass === 'Enumeration'" v-model="uml.literals" label="Literals" row="Literal" placeholder="RED" @save="add()" />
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
        <template v-if="compartments">
          <UmlRowsField v-model="uml.attributes" label="Attributes" row="Attribute" placeholder="-id: UUID [0..1]" @save="add()" />
          <UmlRowsField v-model="uml.operations" label="Operations" row="Operation" placeholder="+place(items: Item [*]): Order" @save="add()" />
        </template>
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
        <template v-if="elementHas(uml.metaclass, 'provided')">
          <input v-model="uml.provided" aria-label="Provided interfaces" placeholder="Provided interfaces, e.g. IOrders" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          <input v-model="uml.required" aria-label="Required interfaces" placeholder="Required interfaces, e.g. IPayments" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
        </template>
      </template>
      <!-- SysML v2 (J140): a usage's type, multiplicity and direction, its short name, the rows of its
           compartments as SysML writes a feature, its doc. Each metaclass offers its own parts. Each
           field says its name over it (J176): a placeholder alone said nothing once typed over. -->
      <div v-if="sysml.metaclass" role="group" aria-label="SysML" class="flex flex-col gap-2">
        <div v-if="sysmlHas('type')" class="flex items-end gap-2">
          <label class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="field-label">Type</span>
            <input v-model="sysml.type" aria-label="Type" :placeholder="sysmlHas('isConjugated') ? 'e.g. FuelPort or ~FuelPort' : 'e.g. Engine'" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          </label>
          <label class="flex w-20 shrink-0 flex-col gap-1">
            <span class="field-label">Multiplicity</span>
            <input v-model="sysml.multiplicity" aria-label="Multiplicity" placeholder="1..*" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          </label>
          <label class="flex w-24 shrink-0 flex-col gap-1">
            <span class="field-label">Direction</span>
            <select v-model="sysml.direction" aria-label="Direction" class="form-select h-8 py-0 text-xs">
              <option value="">None</option>
              <option v-for="direction in SYSML_DIRECTIONS" :key="direction" :value="direction">{{ direction }}</option>
            </select>
          </label>
        </div>
        <!-- A parameter of the action it stands in, drawn as a pin on its border (#103). -->
        <label v-if="sysmlHas('isParameter')" class="flex items-center gap-2 text-xs">
          <input v-model="sysml.isParameter" type="checkbox" aria-label="Parameter: a pin on its action" />
          Parameter: a pin on its action
        </label>
        <UmlRowsField v-if="sysmlHas('attributes')" v-model="sysml.attributes" label="attributes" row="Attribute" placeholder="mass : Real" @save="add()" />
        <UmlRowsField v-if="sysmlHas('ports')" v-model="sysml.ports" label="ports" row="Port" placeholder="in fuel : ~FuelPort" @save="add()" />
        <!-- A requirement's subject and constraints, a constraint's expression (SysML 5/10). -->
        <label v-if="sysmlHas('subject')" class="flex flex-col gap-1">
          <span class="field-label">Subject</span>
          <input v-model="sysml.subject" aria-label="Subject" placeholder="e.g. v : Vehicle" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
        </label>
        <UmlRowsField v-if="sysmlHas('require')" v-model="sysml.require" label="require constraints" row="Require constraint" placeholder="{ v.mass <= 2000 }" @save="add()" />
        <UmlRowsField v-if="sysmlHas('assume')" v-model="sysml.assume" label="assume constraints" row="Assume constraint" placeholder="{ v.fuel > 0 }" @save="add()" />
        <!-- Its stakeholders and concerns, and the concerns it frames (SysML 5/10): rows of their compartments. -->
        <UmlRowsField v-if="sysmlHas('stakeholders')" v-model="sysml.stakeholders" label="stakeholders" row="Stakeholder" placeholder="se : 'Systems Engineer'" @save="add()" />
        <UmlRowsField v-if="sysmlHas('concerns')" v-model="sysml.concerns" label="concerns" row="Concern" placeholder="noise : Noise" @save="add()" />
        <UmlRowsField v-if="sysmlHas('frames')" v-model="sysml.frames" label="frames" row="Frame" placeholder="A concern it frames, e.g. modularity" @save="add()" />
        <label v-if="sysmlHas('expression')" class="flex flex-col gap-1">
          <span class="field-label">Expression</span>
          <textarea v-model="sysml.expression" aria-label="Expression" placeholder="e.g. mass <= 2000" rows="2" autocomplete="off" class="border-input bg-background rounded-md border px-2 py-1.5 text-xs outline-none focus-visible:ring-2 font-mono" @keydown.enter.ctrl.prevent="add()" @keydown.enter.meta.prevent="add()" />
        </label>
        <!-- Behaviour (SysML 6/10): an action's parameters, drawn as pins; a state's entry, do and exit; what a send or an accept says; what a perform performs. -->
        <UmlRowsField v-if="sysmlHas('parameters')" v-model="sysml.parameters" label="parameters" row="Parameter" placeholder="in fuel : Fuel" @save="add()" />
        <template v-if="sysmlHas('entry')">
          <label v-for="which in (['entry', 'do', 'exit'] as const)" :key="which" class="flex flex-col gap-1">
            <span class="field-label">{{ `${which[0]!.toUpperCase()}${which.slice(1)} action` }}</span>
            <input v-model="sysml[which]" :aria-label="`${which[0]!.toUpperCase()}${which.slice(1)} action`" placeholder="e.g. action ignite" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          </label>
        </template>
        <template v-if="sysmlHas('payload')">
          <label class="flex flex-col gap-1">
            <span class="field-label">Payload</span>
            <input v-model="sysml.payload" aria-label="Payload" :placeholder="sysmlHas('receiver') ? 'What it sends, e.g. Stop()' : 'What it accepts, e.g. sig : Signal'" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
          </label>
          <div class="flex gap-2">
            <label class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="field-label">Via</span>
              <input v-model="sysml.via" aria-label="Via" placeholder="A port, e.g. p" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
            </label>
            <label v-if="sysmlHas('receiver')" class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="field-label">Receiver</span>
              <input v-model="sysml.receiver" aria-label="Receiver" placeholder="e.g. driver" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
            </label>
          </div>
        </template>
        <label v-if="sysmlHas('performs')" class="flex flex-col gap-1">
          <span class="field-label">Performs</span>
          <input v-model="sysml.performs" aria-label="Performs" placeholder="The action it performs, e.g. steer" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
        </label>
        <!-- A case's objective (SysML 7/10). -->
        <label v-if="sysmlHas('objective')" class="flex flex-col gap-1">
          <span class="field-label">Objective</span>
          <textarea v-model="sysml.objective" aria-label="Objective" placeholder="What the case is for" rows="2" autocomplete="off" class="border-input bg-background rounded-md border px-2 py-1.5 text-xs outline-none focus-visible:ring-2" @keydown.enter.ctrl.prevent="add()" @keydown.enter.meta.prevent="add()" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="field-label">Short name</span>
          <input v-model="sysml.shortName" aria-label="Short name" placeholder="e.g. V1" autocomplete="off" class="border-input bg-background h-8 rounded-md border px-2 text-xs outline-none focus-visible:ring-2" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="field-label">Doc</span>
          <textarea v-model="sysml.doc" aria-label="Doc" placeholder="What it is, as its doc comment says" rows="2" autocomplete="off" class="border-input bg-background rounded-md border px-2 py-1.5 text-xs outline-none focus-visible:ring-2" @keydown.enter.ctrl.prevent="add()" @keydown.enter.meta.prevent="add()" />
        </label>
      </div>
      <!-- Markdown; Enter makes a new line here, so Ctrl or Cmd with Enter saves. -->
      <p v-if="linked && details.description" data-testid="linked-description" class="text-muted-foreground max-h-32 overflow-y-auto rounded-md border px-2 py-1.5 text-sm whitespace-pre-wrap">{{ details.description }}</p>
      <div v-else-if="!linked && !isConstraint" class="flex flex-col gap-1">
        <label :for="`${id}-description`" class="field-label">{{ isNote ? 'Note' : 'Description' }}</label>
        <MarkdownField
          :field-id="`${id}-description`"
          v-model="details.description"
          :label="isNote ? 'Note' : 'Description'"
          :autofocus="isNote"
          :placeholder="isNote ? 'What to remember. Markdown works; Ctrl or Cmd with Enter adds it.' : isCode ? 'Fields, then --- on a line of its own, then methods. Markdown works.' : 'What it does. Markdown works.'"
          :class="isTable || uml.metaclass || sysml.metaclass ? 'h-20 text-sm' : 'h-32 text-sm'"
          @save="add()"
          @cancel="emit('cancel')"
        />
      </div>
      <ColumnsField v-if="isTable" v-model="details.columns" @save="add()" />
      <div v-if="isCode" class="flex gap-2">
        <div class="flex w-28 shrink-0 flex-col gap-1">
          <label :for="`${id}-language`" class="field-label">Language</label>
          <select :id="`${id}-language`" v-model="code.language" class="form-select">
            <option v-for="language in CODE_LANGUAGES" :key="language.name">{{ language.name }}</option>
            <option>{{ OTHER_LANGUAGE }}</option>
          </select>
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <label :for="`${id}-construct`" class="field-label">What it is</label>
          <select v-if="constructs.length > 0" :id="`${id}-construct`" v-model="code.construct" class="form-select">
            <option v-for="construct in constructs" :key="construct">{{ construct }}</option>
          </select>
          <Input v-else :id="`${id}-construct`" v-model="code.construct" placeholder="e.g. Zig struct" class="h-9" />
        </div>
      </div>
      <div v-if="hasTechnology" class="flex gap-1.5">
        <div class="flex grow flex-col gap-1">
          <label :for="`${id}-technology`" class="field-label">Technology</label>
          <Input :id="`${id}-technology`" v-model="details.technology" placeholder="e.g. Vue 3 or PostgreSQL" class="h-9" />
        </div>
        <!-- C4's instance count of a deployment node: "1..10" is drawn "x1..10" (J84). -->
        <div v-if="takes.instances" class="flex w-24 flex-col gap-1">
          <label :for="`${id}-instances`" class="field-label">Instances</label>
          <Input :id="`${id}-instances`" v-model="details.instances" title="How many instances it runs, e.g. 1..10" placeholder="x1..10" maxlength="20" class="h-9" />
        </div>
      </div>
      <label v-if="canBeExternal" class="text-muted-foreground flex items-center gap-2 text-sm">
        <input v-model="details.external" type="checkbox" class="accent-primary size-4" :disabled="linked !== undefined" />
        External: not ours
      </label>
      <template v-if="shapeShown || umlRowShown">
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
          <select v-if="shapeShown" v-model="details.shape" aria-label="Shape" class="form-select">
            <option value="">Rectangle</option>
            <optgroup label="Basic">
              <option v-for="shape in BASIC_SHAPES" :key="shape" :value="shape">{{ SHAPE_ABOUT[shape].label }}</option>
            </optgroup>
            <optgroup label="Flowchart">
              <option v-for="shape in BOX_SHAPES.filter((shape) => !BASIC_SHAPES.includes(shape) && !NETWORK_SHAPES.includes(shape))" :key="shape" :value="shape">{{ SHAPE_ABOUT[shape].label }}</option>
            </optgroup>
            <optgroup label="Network">
              <option v-for="shape in NETWORK_SHAPES" :key="shape" :value="shape">{{ SHAPE_ABOUT[shape].label }}</option>
            </optgroup>
          </select>
          <!-- What it is in UML: most boxes are no UML element; only where UML is in use (J117). -->
          <div v-if="umlRowShown" class="flex items-center gap-2">
            <select v-model="uml.metaclass" aria-label="UML" title="What it is in UML" class="form-select min-w-0 flex-1">
              <option value="">UML kind: none</option>
              <optgroup v-for="group in UML_METACLASS_GROUPS" :key="group.library" :label="group.library">
                <option v-for="one in group.metaclasses" :key="one.metaclass" :value="one.metaclass">{{ one.label }}</option>
              </optgroup>
            </select>
            <select v-if="uml.metaclass === 'Pseudostate'" v-model="uml.kind" aria-label="Pseudostate kind" class="form-select min-w-0 flex-1">
              <option v-for="kind in PSEUDOSTATE_KINDS" :key="kind" :value="kind">{{ PSEUDOSTATE_LABEL[kind] }}</option>
            </select>
            <label v-if="isClassifier(uml.metaclass)" class="text-muted-foreground flex shrink-0 items-center gap-1.5 text-sm">
              <input v-model="uml.isAbstract" type="checkbox" class="accent-primary size-4" />
              Abstract
            </label>
          </div>
        </div>
      </template>
    </fieldset>
    <div v-if="inherited" class="flex justify-end gap-1">
      <Button type="button" variant="ghost" @click="emit('cancel')">Close</Button>
      <Button v-focus type="button" @click="emit('openDefinition')">Open {{ inherited.definition ?? 'its definition' }}</Button>
    </div>
    <div v-else class="flex justify-end gap-1">
      <Button type="button" variant="ghost" @click="emit('cancel')">Cancel</Button>
      <Button type="submit">{{ edit ? 'Save' : 'Add' }}</Button>
    </div>
  </form>
</template>
