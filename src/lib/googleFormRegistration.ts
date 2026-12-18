import { supabase } from './supabase'

export interface RegistrationForm {
  branch_id: number
  form_url: string
  form_id: string
  enabled: boolean
  last_imported_at: string | null
}

export async function getRegistrationForm(branchId: number) {
  const { data, error } = await supabase.from('branch_registration_forms')
    .select('branch_id,form_url,form_id,enabled,last_imported_at').eq('branch_id', branchId).maybeSingle()
  if (error) throw new Error(error.message)
  return data as RegistrationForm | null
}

export async function configureRegistrationForm(branchId: number, formUrl: string) {
  const { data, error } = await supabase.rpc('configure_registration_form', { p_branch_id: branchId, p_form_url: formUrl.trim() })
  if (error) throw new Error(error.message)
  return data as string
}

export async function disableRegistrationForm(branchId: number) {
  const { error } = await supabase.rpc('disable_registration_form', { p_branch_id: branchId })
  if (error) throw new Error(error.message)
}

export function registrationScript(formId: string) {
  // Only public connection details go into the script; the private form key goes in Script Properties.
  return `// Titan Storm: import four fields only, with no class enrolment.
const TITAN_URL = ${JSON.stringify(import.meta.env.VITE_SUPABASE_URL?.trim() || '')};
const TITAN_PUBLIC_KEY = ${JSON.stringify(import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '')};
const TITAN_FORM_ID = ${JSON.stringify(formId)};
const TITAN_QUESTIONS = {
  name: 'Player Name',
  age: 'Age',
  parentName: 'Parent Name',
  parentPhone: 'Parent Contact Number'
};

// Run once in the FORM's Script editor after setting TITAN_FORM_KEY in Script Properties.
// Re-running setup does not add duplicate triggers. Existing form responses are not imported.
function setupTitanRegistration() {
  const form = FormApp.getActiveForm();
  if (!form || form.getId() !== TITAN_FORM_ID) throw new Error('Open the Script editor from the connected Google Form.');
  if (!PropertiesService.getScriptProperties().getProperty('TITAN_FORM_KEY')) throw new Error('Add TITAN_FORM_KEY in Project Settings > Script Properties first.');
  const mapping = {};
  Object.keys(TITAN_QUESTIONS).forEach(function(field) {
    const items = form.getItems().filter(function(item) { return item.getTitle().trim() === TITAN_QUESTIONS[field]; });
    if (items.length !== 1 || items[0].getType() !== FormApp.ItemType.TEXT) {
      throw new Error('Expected exactly one Short answer question: ' + TITAN_QUESTIONS[field]);
    }
    if (!items[0].asTextItem().isRequired()) throw new Error('Mark this question required: ' + TITAN_QUESTIONS[field]);
    mapping[field] = String(items[0].getId());
  });
  PropertiesService.getScriptProperties().setProperty('TITAN_QUESTION_IDS', JSON.stringify(mapping));
  const exists = ScriptApp.getProjectTriggers().some(function(trigger) {
    return trigger.getHandlerFunction() === 'onTitanRegistrationSubmit'
      && trigger.getTriggerSourceId() === TITAN_FORM_ID;
  });
  if (!exists) ScriptApp.newTrigger('onTitanRegistrationSubmit').forForm(form).onFormSubmit().create();
}

function onTitanRegistrationSubmit(event) {
  if (!event || !event.response || !event.source || event.source.getId() !== TITAN_FORM_ID) {
    throw new Error('Submit the connected Google Form to test; do not run this function manually.');
  }
  try {
    sendTitanResponse(event.response);
  } catch (error) {
    throw new Error(error.message + ' Response ID: ' + event.response.getId());
  }
}

function sendTitanResponse(response) {
  const properties = PropertiesService.getScriptProperties();
  const key = properties.getProperty('TITAN_FORM_KEY');
  const mapping = JSON.parse(properties.getProperty('TITAN_QUESTION_IDS') || 'null');
  if (!key || !mapping) throw new Error('Complete the Titan registration setup first.');
  const answers = {};
  response.getItemResponses().forEach(function(item) {
    answers[String(item.getItem().getId())] = String(item.getResponse()).trim();
  });
  function answer(field) {
    const value = answers[mapping[field]];
    if (!value) throw new Error('Missing answer: ' + TITAN_QUESTIONS[field] + '. If questions changed, run setup again.');
    return value;
  }
  const age = answer('age');
  if (!/^\\d{1,3}$/.test(age) || Number(age) > 120) throw new Error('Age must be a whole number between 0 and 120.');
  const payload = {
    p_key: key, p_form_id: TITAN_FORM_ID, p_response_id: response.getId(),
    p_name: answer('name'), p_age: Number(age),
    p_parent_name: answer('parentName'), p_parent_contact: answer('parentPhone')
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    let result;
    try {
      result = UrlFetchApp.fetch(TITAN_URL + '/rest/v1/rpc/import_google_form_student', {
        method: 'post', contentType: 'application/json',
        headers: { apikey: TITAN_PUBLIC_KEY },
        payload: JSON.stringify(payload), muteHttpExceptions: true
      });
    } catch (_) {
      if (attempt === 2) throw new Error('Connection failed. Use retryTitanResponse after restoring the connection.');
      Utilities.sleep(1000 * (attempt + 1));
      continue;
    }
    const status = result.getResponseCode();
    if (status >= 200 && status < 300 && JSON.parse(result.getContentText()).ok === true) return;
    if ((status === 429 || status >= 500) && attempt < 2) {
      Utilities.sleep(1000 * (attempt + 1));
      continue;
    }
    // Do not log student information or credentials.
    throw new Error('Import failed (HTTP ' + status + '). Check the connection key, active branch and answers. Use retryTitanResponse after fixing the issue.');
  }
}

// For a failed import, add TITAN_RETRY_RESPONSE_ID in Script Properties using the ID
// from Executions, then run this function. Already imported responses are safe to retry.
function retryTitanResponse() {
  const form = FormApp.getActiveForm();
  if (!form || form.getId() !== TITAN_FORM_ID) throw new Error('Wrong Google Form.');
  const id = PropertiesService.getScriptProperties().getProperty('TITAN_RETRY_RESPONSE_ID');
  if (!id) throw new Error('Add TITAN_RETRY_RESPONSE_ID in Script Properties first.');
  sendTitanResponse(form.getResponse(id));
}
`
}
