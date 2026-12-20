import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api } from '../../api/http.js';
import { Field } from '../../components/Field.jsx';
import { QueryBoundary } from '../../components/QueryBoundary.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { useSubmit } from '../../hooks/useSubmit.js';
import { fieldErrors, formMessage, issuesOf } from '../../lib/apiErrors.js';
import { halalasToRiyals } from '../../lib/format.js';
import {
  checkFields,
  formSize,
  fromFormSchema,
  groupFormIssues,
  isBuilderCompatible,
  MAX_JSON_LENGTH,
  syncQuantityField,
  toFormSchema,
} from '../../lib/formBuilder.js';
import { FormBuilder } from './FormBuilder.jsx';
import { FormPreview } from './FormPreview.jsx';

// Create and edit a service. The price is typed in riyals ("25.50") and sent as TEXT: the server converts it
// to halalas without floating point. The booking form is edited with the visual builder and sent as the same JSON
// OBJECT as always ({ fields: [...] }); the server validates it (and refuses credential fields: ADR-013).
// A saved form the builder cannot show without losing something (an old or hand-edited row) is displayed read-only,
// and is left untouched on save unless the admin starts a new form.

const MODELS = [
  { value: 'FIXED', label: 'سعر ثابت' },
  { value: 'PER_UNIT', label: 'حسب الوحدة (مثل: للنسخة)' },
  { value: 'MONTHLY', label: 'شهري' },
];

const EMPTY = {
  serviceGroupId: '',
  slug: '',
  nameAr: '',
  descriptionAr: '',
  pricingModel: 'FIXED',
  price: '',
  priceUnitLabel: '',
  requiredDocs: '',
  sortOrder: '0',
};

function toValues(service) {
  return {
    serviceGroupId: String(service.serviceGroupId),
    slug: service.slug,
    nameAr: service.nameAr,
    descriptionAr: service.descriptionAr,
    pricingModel: service.pricingModel,
    price: halalasToRiyals(service.priceHalalas),
    priceUnitLabel: service.priceUnitLabel ?? '',
    requiredDocs: (service.requiredDocsAr ?? []).join('\n'),
    sortOrder: String(service.sortOrder),
  };
}

// The builder state of a service: its fields, or (when the saved form cannot be shown) the raw JSON to display.
// A PER_UNIT service always has its locked quantity field; other models never do (see lib/formBuilder.js).
function toFormState(service) {
  if (!service) return { fields: [], legacy: null };
  if (!isBuilderCompatible(service.formSchema)) return { fields: [], legacy: service.formSchema };
  const { fields } = syncQuantityField(fromFormSchema(service.formSchema), service.pricingModel);
  return { fields, legacy: null };
}

// Builds the request body. `fields` is the builder list, or null when the old form is left as it is (the body then
// has no formSchema at all, and the server keeps the stored one).
export function buildBody(values, isNew, fields) {
  const body = {
    serviceGroupId: Number(values.serviceGroupId),
    nameAr: values.nameAr,
    descriptionAr: values.descriptionAr,
    pricingModel: values.pricingModel,
    price: values.price.trim(),
    priceUnitLabel: values.pricingModel === 'FIXED' ? null : values.priceUnitLabel,
    requiredDocsAr: values.requiredDocs
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    sortOrder: Number(values.sortOrder === '' ? 0 : values.sortOrder),
  };
  if (fields) body.formSchema = toFormSchema(fields);
  if (isNew) body.slug = values.slug;
  return { body };
}

// `initial`: values to start a NEW service with (ADR-066: a customer's request pre-fills the name, description and
// group). `createPath`: where a new service is posted (default the catalog; a request posts to its own route so the
// service and the request are saved together). `backTo`: where Save and Cancel go back to.
export function ServiceForm({
  service,
  groups,
  initial,
  createPath = '/admin/services',
  backTo = '/admin/services',
  submitLabel = 'حفظ',
}) {
  const isNew = !service;
  const navigate = useNavigate();
  const [values, setValues] = useState(() =>
    service ? toValues(service) : { ...EMPTY, ...initial },
  );
  const [form, setForm] = useState(() => toFormState(service));
  const [quantityNote, setQuantityNote] = useState('');
  const [clientErrors, setClientErrors] = useState({});
  const save = useSubmit(async (body) =>
    isNew ? api.post(createPath, body) : api.patch(`/admin/services/${service.id}`, body),
  );
  const errors = fieldErrors(save.error);
  const formIssues = groupFormIssues(
    issuesOf(save.error).filter((issue) => issue.path.startsWith('formSchema')),
    form.fields,
  );

  const setValue = (name, value) => {
    setValues((old) => ({ ...old, [name]: value }));
    if (name !== 'pricingModel' || form.legacy) return;
    // Changing the price model adds or removes the locked quantity field; say so, so it is not a surprise.
    const synced = syncQuantityField(form.fields, value);
    setForm({ ...form, fields: synced.fields });
    setQuantityNote(
      (synced.added && 'أُضيف حقل العدد (quantity) لأن السعر أصبح حسب الوحدة.') ||
        (synced.removed && 'حُذف حقل العدد (quantity) لأن السعر لم يعد حسب الوحدة.') ||
        '',
    );
  };

  // The old form was not shown by the builder: starting over replaces it with an empty one.
  const startNewForm = () => {
    setForm({ fields: syncQuantityField([], values.pricingModel).fields, legacy: null });
    setQuantityNote('');
  };

  async function onSubmit(event) {
    event.preventDefault();
    const found = form.legacy ? {} : checkFields(form.fields, values.pricingModel);
    const tooLarge = !form.legacy && formSize(form.fields) > MAX_JSON_LENGTH;
    setClientErrors(found);
    if (Object.keys(found).length > 0 || tooLarge) return; // no request: the form has problems the admin can fix
    const { body } = buildBody(values, isNew, form.legacy ? null : form.fields);
    if (await save.run(body)) navigate(backTo);
  }

  return (
    <div className="split">
      <form
        className="form"
        onSubmit={onSubmit}
        noValidate
        aria-label={isNew ? 'إضافة خدمة' : 'تعديل خدمة'}
      >
        <Field
          label="التصنيف / المجموعة"
          name="serviceGroupId"
          as="select"
          value={values.serviceGroupId}
          onChange={setValue}
          error={errors.serviceGroupId}
        >
          <option value="">اختر…</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.category.nameAr} / {group.nameAr}
            </option>
          ))}
        </Field>
        {isNew && (
          <Field
            label="المعرّف (slug)"
            name="slug"
            dir="ltr"
            hint="حروف إنجليزية صغيرة وأرقام وشرطات. لا يمكن تغييره لاحقاً لأنه جزء من رابط الخدمة."
            value={values.slug}
            onChange={setValue}
            error={errors.slug}
          />
        )}
        <Field
          label="اسم الخدمة"
          name="nameAr"
          value={values.nameAr}
          onChange={setValue}
          error={errors.nameAr}
        />
        <Field
          label="الوصف"
          name="descriptionAr"
          as="textarea"
          rows={4}
          value={values.descriptionAr}
          onChange={setValue}
          error={errors.descriptionAr}
        />
        <Field
          label="نموذج السعر"
          name="pricingModel"
          as="select"
          value={values.pricingModel}
          onChange={setValue}
          error={errors.pricingModel}
        >
          {MODELS.map((model) => (
            <option key={model.value} value={model.value}>
              {model.label}
            </option>
          ))}
        </Field>
        <Field
          label="السعر بالريال"
          name="price"
          dir="ltr"
          inputMode="decimal"
          hint="مثل 25 أو 25.50"
          value={values.price}
          onChange={setValue}
          error={errors.price}
        />
        {values.pricingModel !== 'FIXED' && (
          <Field
            label="وحدة السعر"
            name="priceUnitLabel"
            hint="مثل: للنسخة، شهرياً"
            value={values.priceUnitLabel}
            onChange={setValue}
            error={errors.priceUnitLabel}
          />
        )}
        <Field
          label="المستندات المطلوبة"
          name="requiredDocs"
          as="textarea"
          rows={6}
          hint="مستند واحد في كل سطر (15 كحد أقصى، 120 حرفًا للسطر). للعرض فقط: لا تطلب كلمات مرور أو رموز تحقق"
          value={values.requiredDocs}
          onChange={setValue}
          error={errors.requiredDocsAr}
        />
        <Field
          label="الترتيب"
          name="sortOrder"
          type="number"
          value={values.sortOrder}
          onChange={setValue}
          error={errors.sortOrder}
        />
        {form.legacy ? (
          <section className="builder" aria-label="نموذج بيانات العميل">
            <h3 className="builder__title">نموذج بيانات العميل</h3>
            <p className="alert" role="status">
              هذا النموذج بصيغة قديمة لا يستطيع المحرّر المرئي عرضها دون فقدان بعض بياناتها، لذلك
              يظهر هنا للقراءة فقط ولن يتغيّر عند الحفظ. لإنشاء نموذج جديد بدلاً منه اضغط الزر أدناه
              (سيُستبدل النموذج القديم).
            </p>
            <pre className="builder__json" dir="ltr">
              {JSON.stringify(form.legacy, null, 2)}
            </pre>
            <button type="button" className="btn btn--ghost" onClick={startNewForm}>
              ابدأ نموذجاً جديداً
            </button>
          </section>
        ) : (
          <FormBuilder
            fields={form.fields}
            onChange={(fields) => setForm({ ...form, fields })}
            pricingModel={values.pricingModel}
            errors={clientErrors}
            serverErrors={formIssues.byKey}
          />
        )}
        {quantityNote && (
          <p className="alert" role="status">
            {quantityNote}
          </p>
        )}
        {formIssues.general.length > 0 && (
          <div className="alert" role="alert">
            مشاكل في النموذج:
            <ul>
              {formIssues.general.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        )}
        {save.error && !Object.keys(errors).length && (
          <p className="alert" role="alert">
            {formMessage(save.error)}
          </p>
        )}
        <div className="actions">
          <button className="btn" type="submit" disabled={save.busy}>
            {save.busy ? 'جارٍ الحفظ…' : submitLabel}
          </button>
          <button className="btn btn--ghost" type="button" onClick={() => navigate(backTo)}>
            إلغاء
          </button>
        </div>
      </form>
      {!form.legacy && <FormPreview fields={form.fields} />}
    </div>
  );
}

export function ServiceEditor() {
  const { id } = useParams();
  usePageTitle(id ? 'تعديل خدمة' : 'إضافة خدمة');
  const groupsQuery = useApi('/admin/service-groups');
  const serviceQuery = useApi(id ? `/admin/services/${encodeURIComponent(id)}` : null);

  return (
    <>
      <h2 className="section-title">{id ? 'تعديل خدمة' : 'إضافة خدمة'}</h2>
      <QueryBoundary query={groupsQuery}>
        {({ groups }) =>
          id ? (
            <QueryBoundary query={serviceQuery}>
              {({ service }) => <ServiceForm key={service.id} service={service} groups={groups} />}
            </QueryBoundary>
          ) : (
            <ServiceForm groups={groups} />
          )
        }
      </QueryBoundary>
    </>
  );
}
