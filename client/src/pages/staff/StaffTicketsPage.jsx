import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { StaffTicketLists } from './StaffTicketLists.jsx';

// "طلباتي" (M7): the employee's ticket lists on their own, without the statistics. Same component as the dashboard,
// so there is one place that decides what an employee sees about their tickets.
export function StaffTicketsPage() {
  usePageTitle('طلباتي');
  return (
    <>
      <DashboardHeader
        title="طلباتي"
        subtitle="الطلبات المسندة إليك، والطلبات المكتملة التي تنتظر إبلاغ العميل."
      />
      <StaffTicketLists />
    </>
  );
}
