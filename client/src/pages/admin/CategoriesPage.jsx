import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { EntityAdmin } from './EntityAdmin.jsx';

const SLUG_HINT = 'حروف إنجليزية صغيرة وأرقام وشرطات، مثل student-services. لا يمكن تغييره لاحقاً.';

const categories = {
  title: 'التصنيفات',
  addLabel: 'إضافة تصنيف',
  path: '/admin/categories',
  listKey: 'categories',
  columns: [
    { key: 'nameAr', label: 'الاسم' },
    { key: 'slug', label: 'المعرّف' },
    { key: 'sortOrder', label: 'الترتيب' },
    { key: 'groups', label: 'المجموعات', render: (row) => row._count.serviceGroups },
  ],
  fields: [
    { name: 'slug', label: 'المعرّف (slug)', hint: SLUG_HINT, dir: 'ltr', createOnly: true },
    { name: 'nameAr', label: 'الاسم بالعربية' },
    { name: 'sortOrder', label: 'الترتيب', type: 'number', number: true },
  ],
  empty: { slug: '', nameAr: '', sortOrder: '0' },
};

function groupsConfig(categoryList) {
  return {
    title: 'مجموعات الخدمات',
    addLabel: 'إضافة مجموعة',
    path: '/admin/service-groups',
    listKey: 'groups',
    columns: [
      { key: 'nameAr', label: 'الاسم' },
      { key: 'category', label: 'التصنيف', render: (row) => row.category.nameAr },
      { key: 'slug', label: 'المعرّف' },
      { key: 'services', label: 'الخدمات', render: (row) => row._count.services },
    ],
    fields: [
      {
        name: 'categoryId',
        label: 'التصنيف',
        as: 'select',
        createOnly: true,
        number: true,
        options: categoryList.map((category) => ({ value: category.id, label: category.nameAr })),
      },
      { name: 'slug', label: 'المعرّف (slug)', hint: SLUG_HINT, dir: 'ltr', createOnly: true },
      { name: 'nameAr', label: 'الاسم بالعربية' },
      { name: 'sortOrder', label: 'الترتيب', type: 'number', number: true },
    ],
    empty: { categoryId: '', slug: '', nameAr: '', sortOrder: '0' },
  };
}

export function CategoriesPage() {
  usePageTitle('التصنيفات والمجموعات');
  const categoryQuery = useApi('/admin/categories');
  const categoryList = categoryQuery.data?.categories ?? [];

  return (
    <>
      <EntityAdmin config={categories} />
      <EntityAdmin config={groupsConfig(categoryList)} />
    </>
  );
}
