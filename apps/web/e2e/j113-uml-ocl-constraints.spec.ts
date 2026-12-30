import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

// J113 OCL constraints: docs/journeys.md#j113-ocl-constraints
// A constraint is a note on its element, `{inv: self.age >= 0}`; one an object breaks is a hint on
// that object, never a refused edit. One that does not parse says where.

/** What the notes of constraints say in an SVG: their lines (in XML, wrapped to the note), one after the other. */
// Wrapped to the note's width, a line may break inside a word: compared without spaces.
const constraintSaid = (svg: string) => [...svg.matchAll(/<text [^>]*xml:space="preserve"[^>]*>([^<]*)<\/text>/g)].map((line) => line[1]).join(' ')

const BROKEN ="Object 'p1' breaks an invariant of Class 'Person': self.age >= 0"
const UNPARSED = /^Constraint 'inv: self\.age >=' does not parse at line 1, column 17: /

test('J113 An invariant on a class: an object that breaks it gets a hint, fixing its slot clears it, and one that does not parse says where', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Person', { attributes: ['+age: Integer'] })

  // "Add constraint" on the class: its form says where what is typed does not parse, as it is typed.
  await editor.cardAction('Person', 'Add constraint')
  const form = page.getByRole('form', { name: 'New box' })
  const ocl = form.getByRole('textbox', { name: 'Constraint' })
  // Added without its OCL, the form stays open and asks for it at its field, which gets the cursor.
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(form.getByText('Give it its OCL.')).toBeVisible()
  await expect(ocl).toHaveAttribute('aria-invalid', 'true')
  await expect(ocl).toHaveAccessibleDescription('Give it its OCL.')
  await expect(ocl).toBeFocused()
  await ocl.fill('inv: self.age >=')
  await expect(form.getByText('Give it its OCL.')).toHaveCount(0)
  await expect(ocl).toHaveAttribute('aria-invalid', 'true')
  await expect(form.getByTestId('constraint-problem')).toHaveText(/^Does not parse at line 1, column 17: .*the end/)
  await ocl.fill('inv: self.age >= 0')
  await expect(ocl).not.toHaveAttribute('aria-invalid', 'true')
  await expect(form.getByTestId('constraint-problem')).toHaveCount(0)
  await form.getByRole('button', { name: 'Add', exact: true }).click()

  // A note on the class, in braces, stuck on it.
  const constraint = editor.element('inv: self.age >= 0')
  await expect(constraint.getByTestId('constraint-text')).toHaveText('{inv: self.age >= 0}')
  await expect(editor.pinOf('inv: self.age >= 0')).toHaveAccessibleName('Stuck on Person')
  await expect(editor.key).toContainText('Constraint: {OCL} in a note')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // An object of the class with age = -1 breaks it: a hint on the object, nothing refused.
  await editor.addObjectOf('p1', 'Person', { age: '-1' })
  await expect(editor.hintMark('p1')).toHaveAccessibleName(`Hint: ${BROKEN}`)
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  await expect(editor.hints).toHaveText([BROKEN])
  await expect(editor.ruleSet('OCL')).toBeChecked()
  await page.keyboard.press('Escape')

  // Fixing the slot clears it.
  await editor.openEditForm('p1')
  const edit = page.getByRole('form', { name: 'Edit box' })
  await edit.getByRole('group', { name: 'Slots' }).getByRole('textbox', { name: 'Slot', exact: true }).first().fill('age = 30')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)

  // Kept over a reload.
  await page.reload()
  await expect(editor.element('inv: self.age >= 0').getByTestId('constraint-text')).toHaveText('{inv: self.age >= 0}')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // Written to XMI: an owned rule of the class, its OCL an opaque expression, the body the
  // expression alone, as other tools read it (#42).
  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const person = [...readXmi(xmi).byId.values()].find((element) => element.attributes.name === 'Person' && element.attributes['xmi:type'] === 'uml:Class')!
  const rule = person.children.find((child) => child.local === 'ownedRule')
  expect(rule?.attributes['xmi:type']).toBe('uml:Constraint')
  const specification = rule!.children.find((child) => child.local === 'specification')!
  expect(specification.attributes['xmi:type']).toBe('uml:OpaqueExpression')
  expect(specification.children.map((child) => [child.local, child.text])).toEqual([['body', 'self.age >= 0'], ['language', 'OCL']])

  // The picture says the constraint in braces, as the canvas does, not its name (#42).
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(constraintSaid(svg).replace(/\s/g, '')).toBe('{inv:self.age&gt;=0}')

  // D2 has no note: the constraint is a page with its braces, joined to its class by a dashed
  // line, and the class it is stuck on is kept in a comment (#43).
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toMatch(/\{\n {2}shape: page\n {2}# UML Constraint\n {2}# UML \{"specification":"inv: self\.age >= 0"\}\n {2}# UML note on Person\w*\n/)
  expect(d2).toMatch(/"\w+" -- "Person\w*": \{\n {2}# UML drawn only\n/)

  // Saved as it was typed when it does not parse: the hint on the note says where it fails.
  await editor.openEditForm('inv: self.age >= 0')
  const again = page.getByRole('form', { name: 'Edit box' })
  await again.getByRole('textbox', { name: 'Constraint' }).fill('inv: self.age >=')
  await again.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('inv: self.age >=').getByTestId('constraint-text')).toHaveText('{inv: self.age >=}')
  await expect(editor.hintMark('inv: self.age >=')).toHaveAccessibleName(new RegExp(`^Hint: ${UNPARSED.source.slice(1)}`))
  await editor.openHints()
  await expect(editor.hints).toHaveText([UNPARSED])
  await page.keyboard.press('Escape')

  // The D2 read back into a workspace of its own: the note stuck on its class again.
  await editor.newWorkspace('From D2')
  await editor.importDiagram('D2', d2)
  await expect(editor.element('inv: self.age >= 0').getByTestId('constraint-text')).toHaveText('{inv: self.age >= 0}')
  await expect(editor.pinOf('inv: self.age >= 0')).toHaveAccessibleName('Stuck on Person')
  expect(consoleErrors).toEqual([])
})

test('J113 The title of a constraint: its OCL while none is typed, the typed one after that whatever its OCL is, and its OCL again once it is emptied', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Person', { attributes: ['+age: Integer'] })
  const added = page.getByRole('form', { name: 'New box' })
  const edited = page.getByRole('form', { name: 'Edit box' })
  const said = (name: string) => editor.element(name).getByTestId('constraint-text')
  /** The form of the constraint `name` opened, its title and its OCL typed where they are given, and saved. */
  const save = async (name: string, { title, ocl }: { title?: string; ocl?: string } = {}) => {
    await editor.openEditForm(name)
    await expect(edited.getByRole('textbox', { name: 'Title' })).toHaveValue(name)
    if (title !== undefined) await edited.getByRole('textbox', { name: 'Title' }).fill(title)
    if (ocl !== undefined) await edited.getByRole('textbox', { name: 'Constraint' }).fill(ocl)
    await edited.getByRole('button', { name: 'Save' }).click()
    await expect(edited).toHaveCount(0)
  }

  // Without a title it is called by its OCL, and by the next one once that is changed.
  await editor.cardAction('Person', 'Add constraint')
  await added.getByRole('textbox', { name: 'Constraint' }).fill('inv: self.age >= 0')
  await added.getByRole('button', { name: 'Add', exact: true }).click()
  await save('inv: self.age >= 0', { ocl: 'inv: self.age >= 16' })
  await expect(said('inv: self.age >= 16')).toHaveText('{inv: self.age >= 16}')

  // A title that is typed is kept: with nothing typed, with another OCL, and over a reload.
  await save('inv: self.age >= 16', { title: 'Of age' })
  await expect(said('Of age')).toHaveText('{inv: self.age >= 16}')
  await save('Of age')
  await save('Of age', { ocl: 'inv: self.age >= 18' })
  await expect(said('Of age')).toHaveText('{inv: self.age >= 18}')
  await page.reload()
  await expect(said('Of age')).toHaveText('{inv: self.age >= 18}')

  // Emptied, it is the OCL again.
  await save('Of age', { title: '' })
  await expect(said('inv: self.age >= 18')).toHaveText('{inv: self.age >= 18}')

  // One typed as the constraint is added is its title from the start.
  await editor.cardAction('Person', 'Add constraint')
  await added.getByRole('textbox', { name: 'Title' }).fill('Not too old')
  await added.getByRole('textbox', { name: 'Constraint' }).fill('inv: self.age < 150')
  await added.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(said('Not too old')).toHaveText('{inv: self.age < 150}')
  expect(consoleErrors).toEqual([])
})

const MANY = 'inv: self.memberEnd->exists(upper > 1)'
const ONE_TO_ONE = "Association 'places' breaks an invariant of Association 'places': self.memberEnd->exists(upper > 1)"

test('J113 A constraint on an association: a note tied to the line, checked against it, in braces in the picture, the rule of the association in XMI and read back', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Person')
  await editor.addClass('Order')
  await editor.connectAs('Person', 'Order', 'Association', { source: '1', target: '1', label: 'places' })

  // "Add constraint" in the form of the line: a note beside it, a dashed line from it to the line.
  await editor.addConstraintOnRelationship('places', MANY)
  await expect(editor.element(MANY).getByTestId('constraint-text')).toHaveText(`{${MANY}}`)
  await expect(editor.tethers).toHaveCount(1)
  await expect(editor.pinOf(MANY)).toHaveCount(0)

  // One to one breaks it: the hint is on the line. Many orders hold it.
  await expect(editor.relationship('places').getByRole('button', { name: `Hint: ${ONE_TO_ONE}` })).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.errors).toHaveCount(0)
  await editor.openRelationshipForm('places')
  await page.getByRole('textbox', { name: 'Target multiplicity' }).fill('*')
  await page.getByRole('textbox', { name: 'Relationship label' }).press('Enter')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // Kept over a reload.
  await editor.waitUntilSaved()
  await page.reload()
  await expect(editor.element(MANY).getByTestId('constraint-text')).toHaveText(`{${MANY}}`)
  await expect(editor.tethers).toHaveCount(1)

  // The picture: the note in braces, the dashed line to the line.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(constraintSaid(svg).replace(/\s/g, '')).toBe('{inv:self.memberEnd-&gt;exists(upper&gt;1)}')
  expect(svg).toContain('data-tether=""')

  // XMI: the rule of the association, which it constrains, the expression alone.
  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const association = [...readXmi(xmi).byId.values()].find((element) => element.attributes['xmi:type'] === 'uml:Association')!
  const rule = association.children.find((child) => child.local === 'ownedRule')!
  expect(rule.attributes).toMatchObject({ 'xmi:type': 'uml:Constraint', constrainedElement: association.attributes['xmi:id'] })
  const body = rule.children.find((child) => child.local === 'specification')!.children.find((child) => child.local === 'body')
  expect(body?.text).toBe('self.memberEnd->exists(upper > 1)')

  // D2 cannot join a line to a line: the line says its constraint in a comment (#43).
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toMatch(/"Person\w*" -- "Order\w*": "places" \{\n {2}# UML Association\n {2}# UML constrained by \w+\n/)

  // Read back into a workspace of its own: on the line again.
  await editor.newWorkspace('From XMI')
  const report = await editor.importXmi(xmi)
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(editor.element(MANY).getByTestId('constraint-text')).toHaveText(`{${MANY}}`)
  await expect(editor.tethers).toHaveCount(1)

  // And from D2: on the line again.
  await editor.newWorkspace('From D2')
  await editor.importDiagram('D2', d2)
  await expect(editor.element(MANY).getByTestId('constraint-text')).toHaveText(`{${MANY}}`)
  await expect(editor.tethers).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

const WITHDRAW = 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: result = balance@pre - amount\npost: balance = balance@pre - amount'
const UNCHECKED = "Constraint 'enough' is not checked: no sequence diagram calls Account::withdraw"
const PRE_BROKEN = "Object 'savings' breaks the precondition enough of Account::withdraw at the call withdraw(500): amount <= balance"
const POST_BROKEN = "Object 'savings' breaks a postcondition of Account::withdraw at the call withdraw(500): result = balance@pre - amount"
const POST_UNKNOWN = "Object 'savings' cannot be checked against a postcondition of Account::withdraw at the call withdraw(500), balance = balance@pre - amount: balance after withdraw(500) is not known: its precondition enough does not hold, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)"

test('J113 Pre- and postconditions run at the calls of a sequence diagram, in order: what the object cannot pay and a wrong reply are hints; unchecked, the note says so', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Account', { attributes: ['+balance: Integer'], operations: ['+withdraw(amount: Integer): Integer'] })
  await editor.cardAction('Account', 'Add constraint')
  const form = page.getByRole('form', { name: 'New box' })
  await form.getByRole('textbox', { name: 'Constraint' }).fill(WITHDRAW)
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(editor.element('enough').getByTestId('constraint-text')).toContainText('pre enough: amount <= balance')

  // Nothing calls withdraw: not checked, and the note says so.
  await expect(editor.hintMark('enough')).toHaveAccessibleName(`Hint: ${UNCHECKED}`)
  await editor.addObjectOf('savings', 'Account', { balance: '100' })

  // A call the object can pay, its reply right: nothing to say.
  await editor.newSequenceDiagram('Withdraw')
  // The caller a class of UML, as the callee: a C4 person would bring C4's hints along.
  await editor.addClass('Clerk')
  await editor.addExisting('savings')
  await editor.addMessage('Clerk', 'savings', 'Synchronous call', 'withdraw(30)')
  await editor.addMessage('savings', 'Clerk', 'Reply', 'withdraw: 70')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // The next call sees the balance the first left (70, as its postcondition determines it), not
  // the object diagram's 100: its reply, 20, is right only there (#43).
  await editor.addMessage('Clerk', 'savings', 'Synchronous call', 'withdraw(50)')
  await editor.addMessage('savings', 'Clerk', 'Reply', 'withdraw: 20')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // One it cannot pay, and a reply that says otherwise than the postcondition: a hint for each, on
  // the object; what the call leaves is not known, and says why.
  await editor.addMessage('Clerk', 'savings', 'Synchronous call', 'withdraw(500)')
  await editor.addMessage('savings', 'Clerk', 'Reply', 'withdraw: 0')
  await expect(editor.hintCount).toHaveAccessibleName('3 hints')
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  await expect(editor.hints).toHaveText([PRE_BROKEN, POST_BROKEN, POST_UNKNOWN])
  await page.keyboard.press('Escape')
  await expect(editor.hintMark('savings')).toHaveAccessibleName(/^3 hints: /)
  expect(consoleErrors).toEqual([])
})

const DEFINED = 'def: overdrawn : Boolean = balance < 0\ninv solvent: not overdrawn'
const INIT = 'context Account::balance : Integer\ninit: 0'
const SOLVENT = "Object 'fresh' breaks the invariant solvent of Class 'Account': not overdrawn"
const SHADOWS = "Constraint 'balance' defines balance, which Class 'Account' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)"
const NOT_CREATED = /^Constraint '.*' is not checked: no sequence diagram creates an object of Account$/
const INIT_BROKEN = "Object 'fresh' has balance = -5 where new creates it, but Class 'Account' gives balance the initial value 0: 0"

test('J113 A definition gives the constraints of its class an attribute and may not take a feature\'s name; an initial value is checked where a create message makes the object', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Account', { attributes: ['+balance: Integer'] })
  const add = async (specification: string) => {
    await editor.cardAction('Account', 'Add constraint')
    const form = page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Constraint' }).fill(specification)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(form).toHaveCount(0)
  }

  // The invariant reads what the definition defines: an object overdrawn breaks it.
  await add(DEFINED)
  await editor.addObjectOf('fresh', 'Account', { balance: '-5' })
  await expect(editor.hintMark('fresh')).toHaveAccessibleName(`Hint: ${SOLVENT}`)

  // A definition that takes the name of an attribute: a hint on its note (OCL 2.4, 7.4.4).
  await add('def: balance : Integer = 1')
  await expect(editor.hintMark('balance')).toHaveAccessibleName(`Hint: ${SHADOWS}`)

  // An initial value: not checked while nothing creates an Account, then at the create message
  // against the slot the object diagram gives the object.
  await add(INIT)
  await editor.openHints()
  await expect(editor.hints).toHaveText([SOLVENT, SHADOWS, NOT_CREATED])
  // The hints hold the corner the sequence diagram's panel takes: closed first, by their count.
  await editor.hintCount.click()
  await expect(editor.hintsPanel).toBeHidden()
  await editor.newSequenceDiagram('Open')
  await editor.addClass('Clerk')
  await editor.addExisting('fresh')
  await editor.addMessage('Clerk', 'fresh', 'Create', 'new')
  await expect(editor.hintCount).toHaveAccessibleName('3 hints')
  await expect(editor.errors).toHaveCount(0)
  await editor.openHints()
  await expect(editor.hints).toHaveText([SOLVENT, SHADOWS, INIT_BROKEN])
  await page.keyboard.press('Escape')

  // The object made with balance = 0 starts as the initial value says, and is not overdrawn.
  await editor.openEditForm('fresh')
  const edit = page.getByRole('form', { name: 'Edit box' })
  await edit.getByRole('group', { name: 'Slots' }).getByRole('textbox', { name: 'Slot', exact: true }).first().fill('balance = 0')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  expect(consoleErrors).toEqual([])
})

const PAY = 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: balance = balance@pre - amount'
const COVERED_AFTER = "Object 'savings' breaks the invariant covered of Class 'Account' after the call withdraw(30) in ref Fee: balance >= 50"

test('J113 Invariants are checked again after each call, and a ref is walked into on the state the calls before it left (#44)', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Account', { attributes: ['+balance: Integer'], operations: ['+withdraw(amount: Integer): Integer'] })
  const add = async (specification: string) => {
    await editor.cardAction('Account', 'Add constraint')
    const form = page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Constraint' }).fill(specification)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(form).toHaveCount(0)
  }
  await add(PAY)
  await add('inv covered: balance >= 50')
  await editor.addObjectOf('savings', 'Account', { balance: '100' })

  // "Fee" on its own: 100 less 30 leaves 70, covered.
  await editor.newSequenceDiagram('Fee')
  await editor.addClass('Clerk')
  await editor.addExisting('savings')
  await editor.addMessage('Clerk', 'savings', 'Synchronous call', 'withdraw(30)')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // "Month" pays 30 and then uses Fee: Fee's call runs on the 70 Month's left, and leaves 40.
  await editor.newSequenceDiagram('Month')
  await editor.addExisting('Clerk')
  await editor.addExisting('savings')
  await editor.addMessage('Clerk', 'savings', 'Synchronous call', 'withdraw(30)')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await editor.addRefFragment('Fee')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.errors).toHaveCount(0)
  await expect(editor.hintMark('savings')).toHaveAccessibleName(`Hint: ${COVERED_AFTER}`)
  await editor.openHints()
  await expect(editor.hints).toHaveText([COVERED_AFTER])
  expect(consoleErrors).toEqual([])
})

test('J113 A ref in an imported sequence diagram names the interaction of its name and is walked into; one that names none says why (#45)', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addClass('Account', { attributes: ['+balance: Integer'], operations: ['+withdraw(amount: Integer): Integer'] })
  const add = async (specification: string) => {
    await editor.cardAction('Account', 'Add constraint')
    const form = page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Constraint' }).fill(specification)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(form).toHaveCount(0)
  }
  await add(PAY)
  await add('inv covered: balance >= 50')
  await editor.addObjectOf('savings', 'Account', { balance: '100' })
  await editor.newSequenceDiagram('Fee')
  await editor.addClass('Clerk')
  await editor.addExisting('savings')
  await editor.addMessage('Clerk', 'savings', 'Synchronous call', 'withdraw(30)')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // On the Overview, another tool's "Month": it pays 30 and uses Fee, then Bonus, which no interaction is called.
  await editor.views.nth(0).click()
  await editor.importMermaid(
    ['sequenceDiagram', '  title Month', '  Clerk->>savings: withdraw(30)', '  Note over Clerk,savings: ref Fee', '  Note over Clerk,savings: ref Bonus'].join('\n'),
  )
  await expect(page.getByRole('tab', { name: 'Month', exact: true })).toHaveAttribute('aria-selected', 'true')
  // Its ref Fee names "Fee": Fee's call runs on the 70 Month's left, and leaves 40.
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.hintMark('savings')).toHaveAccessibleName(`Hint: ${COVERED_AFTER}`)
  await expect(page.getByRole('button', { name: 'Open fragment ref Bonus' })).toHaveCount(0)
  await expect(page.getByText('Names no interaction: no interaction is called "Bonus"')).toBeVisible()
  await page.getByRole('button', { name: 'Open fragment ref Fee' }).click()
  await expect(page.getByRole('tab', { name: 'Fee', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
