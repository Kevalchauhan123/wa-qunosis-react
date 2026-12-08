// Shared WhatsApp Flow helpers: ready-made templates, builder model -> Flow JSON,
// and a local validator. Used by the browser AND the server (no DOM code here).
//
// Based on Meta's Flow JSON reference (checked Dec 2026):
//   https://developers.facebook.com/docs/whatsapp/flows/reference/flowjson
//   https://developers.facebook.com/docs/whatsapp/flows/reference/components
// Flow JSON 7.3 is Meta's recommended version. Meta still validates on upload
// and returns `validation_errors`, which the UI shows.

export const FLOW_JSON_VERSION = '7.3';

export const FLOW_CATEGORIES = [
  'LEAD_GENERATION', 'APPOINTMENT_BOOKING', 'SURVEY', 'CONTACT_US',
  'CUSTOMER_SUPPORT', 'SIGN_UP', 'SIGN_IN', 'OTHER',
];

// Builder field kinds -> how they show in the UI
export const FIELD_KINDS = {
  heading:  { label: 'Heading',         component: 'TextHeading',       input: false },
  text:     { label: 'Text',            component: 'TextBody',          input: false },
  input:    { label: 'Short answer',    component: 'TextInput',         input: true },
  textarea: { label: 'Paragraph',       component: 'TextArea',          input: true },
  dropdown: { label: 'Dropdown',        component: 'Dropdown',          input: true, options: true },
  radio:    { label: 'Single choice',   component: 'RadioButtonsGroup', input: true, options: true },
  checkbox: { label: 'Multiple choice', component: 'CheckboxGroup',     input: true, options: true },
  date:     { label: 'Date',            component: 'DatePicker',        input: true },
  optin:    { label: 'Opt-in',          component: 'OptIn',             input: true },
};

export const INPUT_TYPES = ['text', 'number', 'email', 'password', 'passcode', 'phone'];
// input-types that accept a `pattern` (Flow JSON 6.2+; helper-text is then mandatory)
export const PATTERN_TYPES = ['text', 'number', 'password', 'passcode'];

// Ready-made validations for short answers. Meta checks these on the phone,
// so the customer can't submit until the answer matches.
export const VALIDATION_PRESETS = {
  none:    { label: 'No validation' },
  name:    { label: 'Name (letters only)', inputType: 'text', minChars: 2, maxChars: 60, pattern: '^[^0-9!@#$%&*()_+=<>?/|{}~]+$', helper: 'Letters only, no numbers or symbols' },
  age:     { label: 'Age 18 to 60', inputType: 'number', minChars: 2, maxChars: 2, pattern: '^(1[89]|[2-5][0-9]|60)$', helper: 'Enter your age in years (18 to 60)' },
  years:   { label: 'Years of experience (0 to 50)', inputType: 'number', minChars: 1, maxChars: 2, pattern: '^([0-9]|[1-4][0-9]|50)$', helper: 'Whole years, e.g. 0, 2 or 10' },
  salary:  { label: 'Monthly salary in ₹', inputType: 'number', minChars: 4, maxChars: 7, pattern: '^[1-9][0-9]{3,6}$', helper: 'Monthly amount in ₹, e.g. 15000' },
  mobile:  { label: 'Indian mobile (10 digits)', inputType: 'number', minChars: 10, maxChars: 10, pattern: '^[6-9][0-9]{9}$', helper: '10-digit mobile number, without +91' },
  pincode: { label: 'PIN code (6 digits)', inputType: 'number', minChars: 6, maxChars: 6, pattern: '^[1-9][0-9]{5}$', helper: '6-digit PIN code' },
  email:   { label: 'Email address', inputType: 'email', maxChars: 80, helper: 'e.g. name@example.com' },
  custom:  { label: 'Custom (regex)' },
};

// Character limits from Meta's components reference
export const LIMITS = {
  TextHeading: { text: 80 },
  TextSubheading: { text: 80 },
  TextBody: { text: 4096 },
  TextInput: { label: 20, 'helper-text': 80 },
  TextArea: { label: 20, 'helper-text': 80 },
  Dropdown: { label: 20, optionTitle: 30, minOptions: 1, maxOptions: 200 },
  RadioButtonsGroup: { label: 30, optionTitle: 30, minOptions: 1, maxOptions: 20 },
  CheckboxGroup: { label: 30, optionTitle: 30, minOptions: 1, maxOptions: 20 },
  DatePicker: { label: 40, 'helper-text': 80 },
  OptIn: { label: 120, maxPerScreen: 5 },
  Footer: { label: 35 },
  screenComponents: 50,
};

// ---------------------------------------------------------------------------
// Ready-made templates (builder models, so they open in the builder for editing)
// ---------------------------------------------------------------------------

const opt = (...titles) => titles.map((t) => ({ title: t }));
// Spread a validation preset into a short-answer field
export const withPreset = (key) => {
  const { label, ...rest } = VALIDATION_PRESETS[key] || {};
  return { validation: key, ...rest };
};

export const FLOW_TEMPLATES = [
  {
    key: 'lead',
    title: 'Lead capture',
    description: 'Name, email, phone and the service they want. Great for ads and website chats.',
    icon: 'target',
    model: {
      name: 'Lead capture',
      category: 'LEAD_GENERATION',
      cta: 'Get started',
      message: 'Thanks for reaching out to Qunosis! Tell us a little about yourself and we will get back to you within a day.',
      screens: [
        {
          id: 'LEAD_DETAILS',
          title: 'Talk to our team',
          footer: 'Submit',
          fields: [
            { kind: 'heading', text: 'Get a free consultation' },
            { kind: 'text', text: 'Share your details and a Qunosis expert will call you back.' },
            { kind: 'input', name: 'full_name', label: 'Full name', inputType: 'text', required: true },
            { kind: 'input', name: 'email', label: 'Email', inputType: 'email', required: true },
            { kind: 'input', name: 'phone', label: 'Phone number', inputType: 'phone', required: false },
            { kind: 'dropdown', name: 'service', label: 'Service', required: true,
              options: opt('WhatsApp API setup', 'Chatbot automation', 'Bulk campaigns', 'CRM integration', 'Something else') },
            { kind: 'textarea', name: 'message', label: 'Anything else?', required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'appointment',
    title: 'Appointment booking',
    description: 'Two screens: pick a service, date and time slot, then confirm contact details.',
    icon: 'calendar',
    model: {
      name: 'Appointment booking',
      category: 'APPOINTMENT_BOOKING',
      cta: 'Book now',
      message: 'Book your appointment with us in under a minute.',
      screens: [
        {
          id: 'APPOINTMENT',
          title: 'Book appointment',
          footer: 'Continue',
          fields: [
            { kind: 'heading', text: 'Choose a slot' },
            { kind: 'dropdown', name: 'service', label: 'Service', required: true,
              options: opt('Product demo', 'Onboarding call', 'Technical support', 'Pricing discussion') },
            { kind: 'date', name: 'date', label: 'Preferred date', required: true },
            { kind: 'radio', name: 'slot', label: 'Time slot', required: true,
              options: opt('10:00 - 12:00', '14:00 - 16:00', '17:00 - 19:00') },
          ],
        },
        {
          id: 'CONTACT',
          title: 'Your details',
          footer: 'Confirm booking',
          fields: [
            { kind: 'input', name: 'full_name', label: 'Full name', inputType: 'text', required: true },
            { kind: 'input', name: 'email', label: 'Email', inputType: 'email', required: false },
            { kind: 'textarea', name: 'notes', label: 'Notes', required: false },
            { kind: 'optin', name: 'reminder', label: 'Send me a reminder on WhatsApp before the appointment', required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'feedback',
    title: 'Feedback form',
    description: 'Rating, what they liked and free-text comments. Send after a purchase or support chat.',
    icon: 'star',
    model: {
      name: 'Customer feedback',
      category: 'SURVEY',
      cta: 'Give feedback',
      message: 'How did we do? Your feedback takes 30 seconds and helps us improve.',
      screens: [
        {
          id: 'FEEDBACK',
          title: 'Feedback',
          footer: 'Send feedback',
          fields: [
            { kind: 'heading', text: 'Rate your experience' },
            { kind: 'radio', name: 'rating', label: 'Overall rating', required: true,
              options: opt('★★★★★ Excellent', '★★★★ Good', '★★★ Okay', '★★ Poor', '★ Very poor') },
            { kind: 'checkbox', name: 'liked', label: 'What did you like?', required: false,
              options: opt('Speed', 'Friendly team', 'Product quality', 'Price', 'Easy to use') },
            { kind: 'textarea', name: 'comments', label: 'Comments', required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'candidate',
    title: 'Candidate registration',
    description: 'Job seeker profile over 4 screens: personal details, location and education, job preferences, availability. Name, age, experience and salary are validated.',
    icon: 'briefcase',
    model: {
      name: 'Candidate registration',
      category: 'SIGN_UP',
      cta: 'Register now',
      message: 'Hi 👋 Find the right job at the right company. Verified companies only, no fees ever. Register in 2 minutes 👇',
      screens: [
        {
          id: 'PERSONAL',
          title: 'About you',
          footer: 'Continue',
          fields: [
            { kind: 'heading', text: 'Let\'s build your profile' },
            { kind: 'text', text: 'It takes about 2 minutes. We only share it with verified companies.' },
            { kind: 'input', name: 'full_name', label: 'Full name', required: true, ...withPreset('name') },
            { kind: 'radio', name: 'gender', label: 'Gender', required: true, options: opt('Male', 'Female', 'Other') },
            { kind: 'input', name: 'age', label: 'Age', required: true, ...withPreset('age') },
          ],
        },
        {
          id: 'LOCATION',
          title: 'Location & education',
          footer: 'Continue',
          fields: [
            { kind: 'dropdown', name: 'city', label: 'City', required: true,
              options: opt('Surat', 'Ahmedabad', 'Vadodara', 'Rajkot', 'Other') },
            { kind: 'input', name: 'area', label: 'Area / locality', required: true, inputType: 'text', minChars: 2, maxChars: 60, helper: 'e.g. Adajan, Vesu, Katargam' },
            { kind: 'dropdown', name: 'education', label: 'Highest education', required: true,
              options: opt('Below 10th', '10th pass', '12th pass', 'Diploma / ITI', 'Graduate', 'Post graduate') },
            { kind: 'input', name: 'degree', label: 'Degree', required: false, inputType: 'text', maxChars: 40, helper: 'If any, e.g. B.Com, B.Tech, BBA' },
          ],
        },
        {
          id: 'JOB',
          title: 'Job preferences',
          footer: 'Continue',
          fields: [
            { kind: 'input', name: 'job_title', label: 'Job title wanted', required: true, inputType: 'text', minChars: 2, maxChars: 50, helper: 'e.g. Accountant, Tele caller, Driver' },
            { kind: 'input', name: 'skill', label: 'Main skill', required: true, inputType: 'text', minChars: 2, maxChars: 50, helper: 'e.g. Communication, Tally, Basic computer' },
            { kind: 'input', name: 'experience_years', label: 'Experience (years)', required: true, ...withPreset('years') },
            { kind: 'input', name: 'expected_salary', label: 'Expected salary ₹', required: true, ...withPreset('salary') },
          ],
        },
        {
          id: 'AVAILABILITY',
          title: 'Availability',
          footer: 'Submit profile',
          fields: [
            { kind: 'radio', name: 'job_type', label: 'Job type', required: true, options: opt('Full time', 'Part time', 'Internship') },
            { kind: 'radio', name: 'work_type', label: 'Work type', required: true, options: opt('Work from office', 'Work from home', 'Field work') },
            { kind: 'dropdown', name: 'notice_period', label: 'Notice period', required: true,
              options: opt('Immediate joiner', '15 days', '1 month', '2 months', '3 months') },
            { kind: 'optin', name: 'consent', label: 'I agree that JobJod may share my profile with verified companies and contact me on WhatsApp', required: true },
          ],
        },
      ],
    },
  },
];

export const BLANK_MODEL = () => ({
  name: 'New flow',
  category: 'OTHER',
  cta: 'Open form',
  message: 'Please fill in this short form.',
  screens: [{ id: 'SCREEN_ONE', title: 'Form', footer: 'Submit', fields: [
    { kind: 'heading', text: 'Tell us about you' },
    { kind: 'input', name: 'full_name', label: 'Full name', inputType: 'text', required: true },
  ] }],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const slug = (s, fallback = 'field') =>
  String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || fallback;

export const screenId = (s, fallback = 'SCREEN') =>
  String(s || '').toUpperCase().replace(/[^A-Z]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || fallback;

const optionId = (title, i) => `${i}_${slug(title, 'option')}`.slice(0, 40);

// ---------------------------------------------------------------------------
// Builder model -> Flow JSON
// ---------------------------------------------------------------------------
// Each screen's inputs are collected in the final `complete` payload. Earlier
// screens are read with global references: ${screen.<ID>.form.<name>}
// (supported since Flow JSON 4.0), so no data has to be passed between screens.

function fieldToComponent(f) {
  const base = { name: f.name };
  if (f.required) base.required = true;
  const dataSource = (f.options || []).filter((o) => String(o.title || '').trim())
    .map((o, i) => ({ id: o.id || optionId(o.title, i), title: String(o.title).trim() }));
  switch (f.kind) {
    case 'heading': return { type: 'TextHeading', text: f.text || '' };
    case 'text': return { type: 'TextBody', text: f.text || '' };
    case 'input': {
      const c = { type: 'TextInput', label: f.label, ...base, 'input-type': f.inputType || 'text' };
      if (f.helper) c['helper-text'] = f.helper;
      if (f.minChars) c['min-chars'] = Number(f.minChars);
      if (f.maxChars) c['max-chars'] = Number(f.maxChars);
      if (f.pattern && PATTERN_TYPES.includes(c['input-type'])) c.pattern = f.pattern;
      return c;
    }
    case 'textarea': {
      const c = { type: 'TextArea', label: f.label, ...base };
      if (f.helper) c['helper-text'] = f.helper;
      if (f.maxLength) c['max-length'] = Number(f.maxLength);
      return c;
    }
    case 'dropdown': return { type: 'Dropdown', label: f.label, ...base, 'data-source': dataSource };
    case 'radio': return { type: 'RadioButtonsGroup', label: f.label, ...base, 'data-source': dataSource };
    case 'checkbox': return { type: 'CheckboxGroup', label: f.label, ...base, 'data-source': dataSource };
    case 'date': return { type: 'DatePicker', label: f.label, ...base };
    case 'optin': return { type: 'OptIn', label: f.label, ...base };
    default: throw new Error(`Unknown field kind: ${f.kind}`);
  }
}

export function modelToFlowJson(model) {
  const screens = model.screens || [];
  const last = screens.length - 1;
  return {
    version: FLOW_JSON_VERSION,
    screens: screens.map((s, i) => {
      const children = s.fields.map(fieldToComponent);
      let action;
      if (i < last) {
        action = { name: 'navigate', next: { type: 'screen', name: screens[i + 1].id }, payload: {} };
      } else {
        const payload = {};
        screens.forEach((scr, si) => {
          scr.fields.filter((f) => FIELD_KINDS[f.kind]?.input && f.name).forEach((f) => {
            payload[f.name] = si === i ? `\${form.${f.name}}` : `\${screen.${scr.id}.form.${f.name}}`;
          });
        });
        action = { name: 'complete', payload };
      }
      children.push({ type: 'Footer', label: s.footer || (i < last ? 'Continue' : 'Submit'), 'on-click-action': action });
      const screen = { id: s.id, title: s.title || s.id };
      if (i === last) { screen.terminal = true; screen.success = true; }
      screen.data = {};
      screen.layout = { type: 'SingleColumnLayout', children };
      return screen;
    }),
  };
}

// ---------------------------------------------------------------------------
// Validator (runs before upload; Meta's own validation_errors still apply)
// ---------------------------------------------------------------------------

export function validateFlowJson(flow) {
  const errors = [];
  const err = (path, message) => errors.push({ path, message });

  if (!flow || typeof flow !== 'object') return [{ path: '', message: 'Flow JSON must be an object' }];
  if (typeof flow.version !== 'string' || !/^\d+\.\d+$/.test(flow.version)) err('version', 'version must be a string like "7.3"');
  if (!Array.isArray(flow.screens) || !flow.screens.length) {
    err('screens', 'Add at least one screen');
    return errors;
  }

  const ids = new Set();
  flow.screens.forEach((s) => s && ids.add(s.id));
  const seen = new Set();
  let terminalCount = 0;

  flow.screens.forEach((s, si) => {
    const p = `screens[${si}]`;
    if (!s || typeof s !== 'object') return err(p, 'Screen must be an object');
    if (!s.id) err(`${p}.id`, 'Screen id is required');
    else {
      if (!/^[A-Z][A-Z_]*$/.test(s.id)) err(`${p}.id`, `Screen id "${s.id}" should use only capital letters and underscores`);
      if (s.id === 'SUCCESS') err(`${p}.id`, '"SUCCESS" is reserved and cannot be a screen id');
      if (seen.has(s.id)) err(`${p}.id`, `Duplicate screen id "${s.id}"`);
      seen.add(s.id);
    }
    if (s.terminal) terminalCount++;
    if (s.layout?.type !== 'SingleColumnLayout') err(`${p}.layout.type`, 'layout.type must be "SingleColumnLayout"');
    const children = s.layout?.children;
    if (!Array.isArray(children) || !children.length) return err(`${p}.layout.children`, 'Screen has no components');
    if (children.length > LIMITS.screenComponents) err(`${p}.layout.children`, `Max ${LIMITS.screenComponents} components per screen`);

    const names = new Set();
    let footers = 0;
    let optins = 0;
    children.forEach((c, ci) => {
      const cp = `${p}.layout.children[${ci}]`;
      const lim = LIMITS[c.type] || {};
      const where = `${s.id || 'screen'} › ${c.label || c.text || c.type}`;
      const checkLen = (key) => {
        if (c[key] != null && lim[key] && String(c[key]).length > lim[key]) {
          err(`${cp}.${key}`, `${where}: ${key} is ${String(c[key]).length} characters (max ${lim[key]})`);
        }
      };
      switch (c.type) {
        case 'TextHeading': case 'TextSubheading': case 'TextBody': case 'TextCaption':
          if (!String(c.text || '').trim()) err(`${cp}.text`, `${s.id}: ${c.type} text cannot be empty`);
          checkLen('text');
          break;
        case 'TextInput': case 'TextArea': case 'Dropdown': case 'RadioButtonsGroup':
        case 'CheckboxGroup': case 'DatePicker': case 'OptIn': {
          if (!String(c.label || '').trim()) err(`${cp}.label`, `${s.id}: ${c.type} needs a label`);
          checkLen('label');
          checkLen('helper-text');
          if (!c.name) err(`${cp}.name`, `${where}: field name is required`);
          else if (!/^[a-zA-Z0-9_]+$/.test(c.name)) err(`${cp}.name`, `${where}: name "${c.name}" may only use letters, numbers and _`);
          else if (names.has(c.name)) err(`${cp}.name`, `${where}: duplicate field name "${c.name}" on this screen`);
          names.add(c.name);
          if (c.type === 'TextInput' && c['input-type'] && !INPUT_TYPES.includes(c['input-type'])) {
            err(`${cp}.input-type`, `${where}: input-type must be one of ${INPUT_TYPES.join(', ')}`);
          }
          if (c.type === 'TextInput') {
            const min = c['min-chars'] != null ? Number(c['min-chars']) : null;
            const max = c['max-chars'] != null ? Number(c['max-chars']) : null;
            if (min != null && !(Number.isInteger(min) && min >= 0)) err(`${cp}.min-chars`, `${where}: min characters must be a whole number`);
            if (max != null && !(Number.isInteger(max) && max >= 1)) err(`${cp}.max-chars`, `${where}: max characters must be a whole number`);
            if (min != null && max != null && min > max) err(`${cp}.min-chars`, `${where}: min characters (${min}) is more than max (${max})`);
            if (c.pattern != null) {
              if (!PATTERN_TYPES.includes(c['input-type'] || 'text')) err(`${cp}.pattern`, `${where}: a pattern only works with input types ${PATTERN_TYPES.join(', ')}`);
              if (!String(c['helper-text'] || '').trim()) err(`${cp}.helper-text`, `${where}: helper text is required when a pattern is set (it tells the customer what to type)`);
              try { new RegExp(c.pattern); } catch { err(`${cp}.pattern`, `${where}: the pattern is not a valid regular expression`); }
              if (/^\/.*\/[a-z]*$/.test(c.pattern)) err(`${cp}.pattern`, `${where}: write the pattern without surrounding slashes`);
            }
          }
          if (c.type === 'TextArea' && c['max-length'] != null && !(Number(c['max-length']) >= 1)) err(`${cp}.max-length`, `${where}: max length must be a positive number`);
          if (c.type === 'OptIn') optins++;
          if ('data-source' in lim || lim.maxOptions) {
            const ds = c['data-source'];
            if (!Array.isArray(ds)) { err(`${cp}.data-source`, `${where}: needs options`); break; }
            if (ds.length < lim.minOptions) err(`${cp}.data-source`, `${where}: add at least ${lim.minOptions} option`);
            if (ds.length > lim.maxOptions) err(`${cp}.data-source`, `${where}: max ${lim.maxOptions} options`);
            const optIds = new Set();
            ds.forEach((o, oi) => {
              if (!o.id || !o.title) err(`${cp}.data-source[${oi}]`, `${where}: each option needs id and title`);
              if (String(o.title || '').length > lim.optionTitle) err(`${cp}.data-source[${oi}].title`, `${where}: option "${o.title}" is longer than ${lim.optionTitle} characters`);
              if (optIds.has(o.id)) err(`${cp}.data-source[${oi}].id`, `${where}: duplicate option id "${o.id}"`);
              optIds.add(o.id);
            });
          }
          break;
        }
        case 'Footer': {
          footers++;
          if (!String(c.label || '').trim()) err(`${cp}.label`, `${s.id}: Footer needs a label`);
          checkLen('label');
          const a = c['on-click-action'];
          if (!a?.name) err(`${cp}.on-click-action`, `${s.id}: Footer needs an on-click-action`);
          else if (a.name === 'navigate') {
            if (s.terminal) err(`${cp}.on-click-action`, `${s.id}: a terminal screen cannot navigate; use "complete"`);
            if (!ids.has(a.next?.name)) err(`${cp}.on-click-action.next`, `${s.id}: navigates to unknown screen "${a.next?.name}"`);
          } else if (a.name === 'complete' && !s.terminal) {
            err(`${cp}.on-click-action`, `${s.id}: "complete" is only allowed on a terminal screen`);
          }
          break;
        }
        default:
          break;
      }
    });
    if (footers > 1) err(`${p}.layout.children`, `${s.id}: only one Footer per screen`);
    if (s.terminal && !footers) err(`${p}.layout.children`, `${s.id}: terminal screens must have a Footer`);
    if (optins > LIMITS.OptIn.maxPerScreen) err(`${p}.layout.children`, `${s.id}: max ${LIMITS.OptIn.maxPerScreen} opt-ins per screen`);
  });

  if (!terminalCount) err('screens', 'At least one screen must be terminal (the last screen)');
  return errors;
}

// Validate the builder model itself (friendlier messages, before JSON generation)
export function validateModel(model) {
  const errors = [];
  if (!String(model.name || '').trim()) errors.push({ path: 'name', message: 'Give the flow a name' });
  if (!FLOW_CATEGORIES.includes(model.category)) errors.push({ path: 'category', message: 'Pick a category' });
  if (!model.screens?.length) errors.push({ path: 'screens', message: 'Add at least one screen' });
  if (String(model.cta || '').length > 30) errors.push({ path: 'cta', message: 'Button text should be 30 characters or less' });
  (model.screens || []).forEach((s) => {
    if (!s.fields.some((f) => FIELD_KINDS[f.kind]?.input)) {
      errors.push({ path: s.id, message: `${s.id}: add at least one question` });
    }
  });
  let json;
  try { json = modelToFlowJson(model); } catch (e) { errors.push({ path: '', message: e.message }); return { errors, json: null }; }
  return { errors: errors.concat(validateFlowJson(json)), json };
}

// First screen id of a Flow JSON (used as the entry screen when sending)
export const entryScreen = (flow) => flow?.screens?.[0]?.id || null;
