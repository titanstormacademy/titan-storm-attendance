import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

// Execute the actual generated Apps Script with Google's services replaced by fakes.
const source = readFileSync(new URL('../src/lib/googleFormRegistration.ts', import.meta.url), 'utf8')
  .replace("import { supabase } from './supabase'", '')
  .replaceAll('import.meta.env', '({ VITE_SUPABASE_URL: "https://example.supabase.co", VITE_SUPABASE_ANON_KEY: "public-test-key" })')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const moduleContext = { exports: {} }
vm.runInNewContext(compiled, moduleContext)
const script = moduleContext.exports.registrationScript('test-form')

function fixture() {
  const properties = new Map([['TITAN_FORM_KEY', 'test-form-key']])
  const titles = ['Player Name', 'Age', 'Parent Name', 'Parent Contact Number']
  const items = titles.map((title, index) => ({
    getTitle: () => title, getId: () => index + 1, getType: () => 'TEXT',
    asTextItem: () => ({ isRequired: () => true }),
  }))
  const answers = ['Test Student', '12', 'Test Parent', '+60123456789']
  const response = {
    getId: () => 'response-1',
    getItemResponses: () => items.map((item, index) => ({ getItem: () => item, getResponse: () => answers[index] })),
  }
  const form = { getId: () => 'test-form', getItems: () => items, getResponse: () => response }
  const requests = []
  const triggers = []
  const statuses = []
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (name) => properties.get(name),
      setProperty: (name, value) => properties.set(name, value),
    }) },
    FormApp: { getActiveForm: () => form, ItemType: { TEXT: 'TEXT' } },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: (name) => ({ forForm: () => ({ onFormSubmit: () => ({ create: () => triggers.push({
        getHandlerFunction: () => name, getTriggerSourceId: () => 'test-form',
      }) }) }) }),
    },
    UrlFetchApp: { fetch: (url, options) => {
      requests.push({ url, ...options, payload: JSON.parse(options.payload) })
      const status = statuses.shift() || 200
      if (status === 'network') throw new Error('Network failure')
      return { getResponseCode: () => status, getContentText: () => JSON.stringify({ ok: true }) }
    } },
    Utilities: { sleep: () => {} },
  }
  vm.createContext(context)
  vm.runInContext(script, context)
  return { context, items, answers, form, response, requests, triggers, properties, statuses }
}

test('setup maps required question IDs and installs only one trigger', () => {
  const f = fixture()
  f.context.setupTitanRegistration()
  f.context.setupTitanRegistration()
  assert.equal(f.triggers.length, 1)
  assert.deepEqual(JSON.parse(f.properties.get('TITAN_QUESTION_IDS')), { name: '1', age: '2', parentName: '3', parentPhone: '4' })
})

test('submission sends only the agreed fields and preserves phone formatting', () => {
  const f = fixture()
  f.context.setupTitanRegistration()
  f.items[0].getTitle = () => 'Renamed question'
  f.context.onTitanRegistrationSubmit({ source: f.form, response: f.response })
  assert.deepEqual(f.requests[0].payload, {
    p_key: 'test-form-key', p_form_id: 'test-form', p_response_id: 'response-1',
    p_name: 'Test Student', p_age: 12, p_parent_name: 'Test Parent', p_parent_contact: '+60123456789',
  })
  assert.equal(f.requests[0].url, 'https://example.supabase.co/rest/v1/rpc/import_google_form_student')
})

test('invalid ages and missing fields never send a request', () => {
  for (const age of ['12 years', '-1', '121', '12.5', '']) {
    const f = fixture()
    f.context.setupTitanRegistration()
    f.answers[1] = age
    assert.throws(() => f.context.onTitanRegistrationSubmit({ source: f.form, response: f.response }))
    assert.equal(f.requests.length, 0)
  }
  const f = fixture()
  f.context.setupTitanRegistration()
  f.answers[2] = ''
  assert.throws(() => f.context.onTitanRegistrationSubmit({ source: f.form, response: f.response }), /Missing answer/)
})

test('setup rejects the wrong form and duplicate or missing questions', () => {
  const f = fixture()
  f.form.getId = () => 'another-form'
  assert.throws(() => f.context.setupTitanRegistration(), /connected Google Form/)
  f.form.getId = () => 'test-form'
  f.items.push(f.items[0])
  assert.throws(() => f.context.setupTitanRegistration(), /exactly one/)
  f.items.pop()
  f.items.pop()
  assert.throws(() => f.context.setupTitanRegistration(), /exactly one/)
  assert.equal(f.triggers.length, 0)
})

test('transient failures retry the same response, permanent failures do not', () => {
  const f = fixture()
  f.context.setupTitanRegistration()
  f.statuses.push('network', 503, 200)
  f.context.onTitanRegistrationSubmit({ source: f.form, response: f.response })
  assert.equal(f.requests.length, 3)
  assert.deepEqual(f.requests[0].payload, f.requests[2].payload)
  f.statuses.push(400)
  assert.throws(() => f.context.onTitanRegistrationSubmit({ source: f.form, response: f.response }), /HTTP 400.*response-1/)
  assert.equal(f.requests.length, 4)
})

test('manual recovery uses the original response and rejects manual trigger execution', () => {
  const f = fixture()
  f.context.setupTitanRegistration()
  assert.throws(() => f.context.onTitanRegistrationSubmit(), /do not run this function manually/)
  f.properties.set('TITAN_RETRY_RESPONSE_ID', 'response-1')
  f.context.retryTitanResponse()
  assert.equal(f.requests[0].payload.p_response_id, 'response-1')
})
