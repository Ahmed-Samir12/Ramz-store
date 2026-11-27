import { usePageTitle } from '../../hooks/usePageTitle.js';
import { EntityAdmin } from './EntityAdmin.jsx';

const config = {
  title: 'الفروع',
  addLabel: 'إضافة فرع',
  path: '/admin/branches',
  listKey: 'branches',
  columns: [
    { key: 'nameAr', label: 'الاسم' },
    { key: 'addressAr', label: 'العنوان' },
    { key: 'workingHours', label: 'ساعات العمل' },
  ],
  fields: [
    {
      name: 'slug',
      label: 'المعرّف (slug)',
      hint: 'مثل olaya-branch. لا يمكن تغييره لاحقاً.',
      dir: 'ltr',
      createOnly: true,
    },
    { name: 'nameAr', label: 'اسم الفرع' },
    { name: 'addressAr', label: 'العنوان' },
    { name: 'workingHours', label: 'ساعات العمل', hint: 'مثل: السبت إلى الخميس، 9 ص - 9 م' },
  ],
  empty: { slug: '', nameAr: '', addressAr: '', workingHours: '' },
};

export function BranchesPage() {
  usePageTitle('الفروع');
  return <EntityAdmin config={config} />;
}
