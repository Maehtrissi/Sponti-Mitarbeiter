import ReviewsCRM from './ReviewsCRM';
import CoursesCRM from './CoursesCRM';
import CourseCalendarCRM from './CourseCalendarCRM';
import NewsCRM from './NewsCRM';
import IndependentCRM from './IndependentCRM';
import AcquisitionCRM from './AcquisitionCRM';
import OperationsDashboard from './OperationsDashboard';
import EmailLogCRM from './EmailLogCRM';
import {supabaseCRMRequest} from './lib/supabaseCRM';
export default function SupabaseCRM() {
  return <IndependentCRM request={supabaseCRMRequest} allowImport={false} newsSection={<NewsCRM />} reviewsSection={<ReviewsCRM />} calendarSection={<CourseCalendarCRM />} acquisitionSection={context=><AcquisitionCRM key={context.openId||'all'} {...context}/>} operationsSection={<OperationsDashboard />} emailLogSection={<EmailLogCRM />} coursesSection={context=><CoursesCRM key={(context.providerId||'all')+(context.assign?'assign':'view')+(context.view||'')} view={context.view} initialProviderId={context.providerId} openNew={context.create} assignExisting={context.assign}/>}  />;
}
