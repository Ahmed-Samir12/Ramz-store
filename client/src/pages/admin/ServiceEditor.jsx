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
import { FormPreview } from './FormPreview.jsx';

// Create and edit a service. The price is typed in riyals ("25.50") and sent as TEXT: the server converts it
// to halalas without floating point. The form JSON is an OBJECT ({ fields: [...] }), parsed here only so a typo
// does not cost a round trip; the server validates it again (and refuses credential fields: ADR-013).

const MODELS = [
  { value: 'FIXED', label: 'سعر ثابت' },
  { value: 'PER_UNIT', label: 'حسب الوحدة (مثل: للنسخة)' },
  { value: 'MONTHLY', label: 'شهري' },
];

const EXAMPLE_FORM = JSON.stringify(
  {
    fields: [
      { name: 'full_name', label: 'الاسم الكامل', type: 'text', required: true, maxLength: 100 },
    ],
  },
  null,
  2,
);

const EMPTY = {
  serviceGroupId: '',
  slug: '',
  nameAr: '',
  descriptionAr: '',
  pricingModel: 'FIXED',
  price: '',
  priceUnitLabel: '',
  requiredDocs: '',
  formSchemaText: EXAMPLE_FORM,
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
    requiredDocs: service.requiredDocsAr.join('\n'),
    formSchemaText: JSON.stringify(service.formSchema, null, 2),
    sortOrder: String(service.sortOrder),
  };
}

// Builds the request body, or returns { jsonError } when the form JSON is not valid JSON.
export function buildBody(values, isNew) {
  let formSchema;
  try {
    formSchema = JSON.parse(values.formSchemaText);
  } catch {
    return { jsonError: true };
  }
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
    formSchema,
    sortOrder: Number(values.sortOrder === '' ? 0 : values.sortOrder),
  };
  if (isNew) body.slug = values.slug;
  return { body };
}

function ServiceForm({ service, groups }) {
  const isNew = !service;
  const navigate = useNavigate();
  const [values, setValues] = useState(() => (service ? toValues(service) : EMPTY));
  const [jsonError, setJsonError] = useState(false);
  const save = useSubmit(async (body) =>
    isNew ? api.post('/admin/services', body) : api.patch(`/admin/services/${service.id}`, body),
  );
  const errors = fieldErrors(save.error);
  const formIssues = issuesOf(save.error).filter((issue) => issue.path.startsWith('formSchema'));

  const setValue = (name, value) => setValues((old) => ({ ...old, [name]: value }));

  async function onSubmit(event) {
    event.preventDefault();
    const { body, jsonError: bad } = buildBody(values, isNew);
    setJsonError(Boolean(bad));
    if (bad) return; // no request: the JSON is not even valid JSON
    if (await save.run(body)) navigate('/admin/services');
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
          rows={4}
          hint="مستند واحد في كل سطر"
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
        <Field
          label="نموذج بيانات العميل (JSON)"
          name="formSchemaText"
          as="textarea"
          className="code"
          rows={12}
          dir="ltr"
          hint="الأنواع: text, number, select, date, checkbox. ممنوع طلب كلمات مرور أو رموز تحقق أو بيانات دخول."
          value={values.formSchemaText}
          onChange={setValue}
          error={
            jsonError
              ? 'هذا النص ليس JSON صحيحاً. راجع الفواصل والأقواس.'
              : errors.formSchema && 'في النموذج مشاكل، انظر القائمة أدناه.'
          }
        />
        {formIssues.length > 0 && (
          <div className="alert" role="alert">
            مشاكل في النموذج:
            <ul>
              {formIssues.map((issue) => (
                <li key={`${issue.path}-${issue.text}`}>
                  <bdi dir="ltr">{issue.path}</bdi>: {issue.text}
                </li>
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
            {save.busy ? 'جارٍ الحفظ…' : 'حفظ'}
          </button>
          <button
            className="btn btn--ghost"
            type="button"
            onClick={() => navigate('/admin/services')}
          >
            إلغاء
          </button>
        </div>
      </form>
      <FormPreview schemaText={values.formSchemaText} />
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
