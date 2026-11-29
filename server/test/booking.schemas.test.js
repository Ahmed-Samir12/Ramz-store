import { describe, expect, it } from 'vitest';
import {
  buildDetailsSchema,
  buildTicketDetails,
  parseStoredBookingForm,
  createBookingBody,
  tryParseStoredBookingForm,
} from '../src/modules/booking/booking.schemas.js';

const fixedForm = {
  fields: [
    {
      name: 'notes',
      label: 'ملاحظات',
      type: 'text',
      required: false,
      maxLength: 10,
    },
    {
      name: 'document_type',
      label: 'نوع المستند',
      type: 'select',
      required: true,
      options: ['هوية', 'جواز سفر'],
    },
    {
      name: 'agree',
      label: 'أوافق',
      type: 'checkbox',
      required: true,
    },
  ],
};

describe('booking form validation', () => {
  it('trims text and accepts valid answers', () => {
    const form = parseStoredBookingForm(fixedForm, 'FIXED');
    const schema = buildDetailsSchema(form);

    const result = schema.safeParse({
      notes: '  اختبار  ',
      document_type: 'هوية',
      agree: true,
    });

    expect(result.success).toBe(true);
    expect(result.data.notes).toBe('اختبار');
  });

  it('rejects fields that are not part of the saved form', () => {
    const form = parseStoredBookingForm(fixedForm, 'FIXED');
    const schema = buildDetailsSchema(form);

    const result = schema.safeParse({
      notes: '',
      document_type: 'هوية',
      agree: true,
      injected: 'unexpected',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a required checkbox when it is not checked', () => {
    const form = parseStoredBookingForm(fixedForm, 'FIXED');
    const schema = buildDetailsSchema(form);

    const result = schema.safeParse({
      notes: '',
      document_type: 'هوية',
      agree: false,
    });

    expect(result.success).toBe(false);
  });

  it('rejects an option that is not in the stored select options', () => {
    const form = parseStoredBookingForm(fixedForm, 'FIXED');
    const schema = buildDetailsSchema(form);

    const result = schema.safeParse({
      notes: '',
      document_type: 'غير مسموح',
      agree: true,
    });

    expect(result.success).toBe(false);
  });

  it('rejects text longer than the stored maxLength', () => {
    const form = parseStoredBookingForm(fixedForm, 'FIXED');
    const schema = buildDetailsSchema(form);

    const result = schema.safeParse({
      notes: 'x'.repeat(10_000),
      document_type: 'هوية',
      agree: true,
    });

    expect(result.success).toBe(false);
  });

  it('validates PER_UNIT quantity and converts it to a number', () => {
    const form = parseStoredBookingForm(
      {
        fields: [
          {
            name: 'quantity',
            label: 'عدد النسخ',
            type: 'number',
            required: true,
            min: 1,
            max: 5,
          },
        ],
      },
      'PER_UNIT',
    );

    const schema = buildDetailsSchema(form);

    expect(schema.safeParse({ quantity: '3' })).toMatchObject({
      success: true,
      data: { quantity: 3 },
    });

    expect(schema.safeParse({ quantity: '6' }).success).toBe(false);
    expect(schema.safeParse({ quantity: '' }).success).toBe(false);
  });

  it('rejects quantity on FIXED and MONTHLY services', () => {
    const form = {
      fields: [
        {
          name: 'quantity',
          label: 'عدد',
          type: 'number',
          required: true,
          min: 1,
          max: 5,
        },
      ],
    };

    expect(() => parseStoredBookingForm(form, 'FIXED')).toThrow();
    expect(() => parseStoredBookingForm(form, 'MONTHLY')).toThrow();
  });

  it('snapshots field definitions with validated values', () => {
    const form = parseStoredBookingForm(fixedForm, 'FIXED');
    const schema = buildDetailsSchema(form);
    const parsed = schema.parse({
      notes: 'ملاحظة',
      document_type: 'هوية',
      agree: true,
    });

    const result = buildTicketDetails(form, parsed);

    expect(result.fields).toEqual([
      {
        name: 'notes',
        label: 'ملاحظات',
        type: 'text',
        required: false,
      },
      {
        name: 'document_type',
        label: 'نوع المستند',
        type: 'select',
        required: true,
      },
      {
        name: 'agree',
        label: 'أوافق',
        type: 'checkbox',
        required: true,
      },
    ]);

    expect(result.values).toEqual(parsed);
  });

  it('rejects a ticket details object above the configured byte limit', () => {
    const form = parseStoredBookingForm(
      {
        fields: Array.from({ length: 20 }, (_, index) => ({
          name: `field_${index}`,
          label: `حقل ${index}`,
          type: 'text',
          required: true,
          maxLength: 300,
        })),
      },
      'FIXED',
    );

    const values = Object.fromEntries(form.fields.map((field) => [field.name, 'ع'.repeat(300)]));

    expect(buildTicketDetails(form, values)).toBeNull();
  });
});

describe('booking form validation: stable messages, omitted blanks, limits (T2.3 fixes)', () => {
  const form = parseStoredBookingForm(fixedForm, 'FIXED');
  const schema = buildDetailsSchema(form);
  const messages = (value) =>
    schema
      .safeParse(value)
      .error?.issues.map((issue) => `${issue.path.join('.')}:${issue.message}`) ?? [];

  it('a missing required answer has the message key "required"', () => {
    expect(messages({})).toEqual(
      expect.arrayContaining(['document_type:required', 'agree:required']),
    );
    expect(messages({ document_type: '   ', agree: true })).toContain('document_type:required');
  });

  it('an unticked required checkbox has the message key "must_be_checked"', () => {
    expect(messages({ document_type: 'هوية', agree: false })).toContain('agree:must_be_checked');
  });

  it('blank optional answers are left out, not stored as empty strings', () => {
    const result = schema.safeParse({ notes: '   ', document_type: 'هوية', agree: true });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ document_type: 'هوية', agree: true });
  });

  it('refuses control characters in text', () => {
    expect(messages({ notes: 'a\u0000b', document_type: 'هوية', agree: true })).toContain(
      'notes:control_characters',
    );
  });

  it('tryParseStoredBookingForm answers null instead of throwing', () => {
    expect(tryParseStoredBookingForm({ fields: 'junk' }, 'FIXED')).toBeNull();
    expect(
      tryParseStoredBookingForm(
        {
          fields: [
            { name: 'quantity', label: 'ع', type: 'number', required: true, min: 1, max: 5 },
          ],
        },
        'FIXED',
      ),
    ).toBeNull();
    expect(tryParseStoredBookingForm(fixedForm, 'FIXED')).not.toBeNull();
  });

  it('the body refuses more answers than a form can have', () => {
    const details = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${i}`, 'x']));
    const result = createBookingBody.safeParse({
      serviceSlug: 'copy',
      branchId: 1,
      fullName: 'عميل تجريبي',
      phone: '0501234567',
      email: 'a@b.sa',
      details,
    });

    expect(result.success).toBe(false);
    expect(result.error.issues[0].message).toBe('too_many_answers');
  });
});
