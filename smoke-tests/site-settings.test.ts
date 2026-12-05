import assert from 'node:assert/strict';
import { phoneCallPreferenceError } from '../lib/contactPreference.ts';
import { publicIntakeInput } from '../lib/publicIntakeInput.ts';

import {
  defaultPublicSiteSettings,
  normalizeHours,
  normalizeProcessorFeatures,
  normalizePublicCopy,
} from '../lib/siteSettings.ts';

export function run() {
  const basic = normalizeProcessorFeatures({ plan: 'basic', smsEnabled: true, webbsEnabled: true });
  assert.equal(basic.smsEnabled, false);
  assert.equal(basic.webbsEnabled, false);

  const custom = normalizeProcessorFeatures({ plan: 'custom' });
  assert.equal(custom.specialtyEnabled, true);

  const copy = normalizePublicCopy({
    acceptedPaymentMethods: ['cash', 'card', 'bad-value'],
    faqItems: [{ question: 'Q', answer: 'A' }, { question: '', answer: '' }],
  });
  assert.deepEqual(copy.acceptedPaymentMethods, ['cash', 'card']);
  assert.equal(copy.faqItems.length, 1);

  const defaults = defaultPublicSiteSettings();
  for (const plan of ['basic', 'texting', 'custom']) {
    assert.equal(normalizeProcessorFeatures({ plan }).phoneCallEnabled, true);
    assert.equal(normalizeProcessorFeatures({ plan, phoneCallEnabled: false }).phoneCallEnabled, false);
    assert.equal(normalizeProcessorFeatures({ plan, phoneCallEnabled: true }).phoneCallEnabled, true);
  }
  assert.ok(phoneCallPreferenceError(false, true));
  assert.equal(phoneCallPreferenceError(false, true, true), '', 'Existing call preferences survive unrelated staff edits');
  assert.equal(phoneCallPreferenceError(false, false, true), '', 'Staff can change a legacy preference to email/text');
  assert.equal(phoneCallPreferenceError(undefined, true), '', 'Old settings preserve existing shop behavior');
  const input = { sex: 'Buck', processType: defaults.processCatalog.find(p => p.active && !p.donationOnly)!.name, prefCall: true };
  assert.equal(publicIntakeInput(input, defaults).prefCall, true);
  const callsDisabled = { ...defaults, features: { ...defaults.features, phoneCallEnabled: false } };
  assert.throws(() => publicIntakeInput(input, callsDisabled), /Phone-call updates are disabled/);
  assert.equal(publicIntakeInput({ ...input, prefCall: false, prefEmail: true }, callsDisabled).prefEmail, true);
  for (const confirmationValidation of ['exact_13', 'exact_15', 'exact_13_or_15']) {
    assert.equal(normalizePublicCopy({ confirmationValidation } as any).confirmationValidation, 'exact_13_or_15');
  }
  assert.deepEqual(normalizeHours([]), defaults.hours);
}
