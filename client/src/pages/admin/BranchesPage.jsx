import { BranchHours } from '../../components/BranchHours.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { EntityAdmin } from './EntityAdmin.jsx';
import { ALL_CLOSED, WeeklyHoursEditor } from './WeeklyHoursEditor.jsx';

// Hours (ADR-061): the table shows the same lines customers see; the form edits them per weekday in Riyadh time.
// A branch still on legacy text has weeklyHours null: the editor shows the text and sends nothing until the admin
// chooses to enter the hours.
const config = {
  title: 'الفروع',
  addLabel: 'إضافة فرع',
  path: '/admin/branches',
  listKey: 'branches',
  columns: [
    { key: 'nameAr', label: 'الاسم' },
    { key: 'addressAr', label: 'العنوان' },
    { key: 'hours', label: 'ساعات العمل', render: (row) => <BranchHours lines={row.hours} /> },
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
    { name: 'weeklyHours', label: 'ساعات العمل', editor: WeeklyHoursEditor },
  ],
  empty: { slug: '', nameAr: '', addressAr: '', weeklyHours: ALL_CLOSED },
};

export function BranchesPage() {
  usePageTitle('الفروع');
  return <EntityAdmin config={config} />;
}
