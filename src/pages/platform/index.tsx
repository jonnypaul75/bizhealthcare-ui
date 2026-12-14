import { AdminsScreen } from './Admins'
import { InvoicesScreen } from './Invoices'
import { OverviewScreen } from './Overview'
import { PlanAccessScreen } from './PlanAccess'
import { PlansScreen } from './Plans'
import { SubscriptionsScreen } from './Subscriptions'
import { TenantsScreen } from './Tenants'
import { TenantPageAccessScreen } from './TenantPageAccess'
import { ThemeScreen } from '../Theme'
import { AiAssistantScreen } from '../workspace/AiAssistant'

export function PlatformPage({ path }: { path: string }) {
  if (path === '/platform') return <OverviewScreen />
  if (path === '/platform/tenants') return <TenantsScreen />
  if (path === '/platform/plans') return <PlansScreen />
  if (path === '/platform/plan-access') return <PlanAccessScreen />
  if (path === '/platform/tenant-access') return <TenantPageAccessScreen />
  if (path === '/platform/subscriptions') return <SubscriptionsScreen />
  if (path === '/platform/invoices') return <InvoicesScreen />
  if (path === '/platform/admins') return <AdminsScreen />
  if (path === '/platform/theme') return <ThemeScreen />
  if (path === '/platform/ai-assistant') return <AiAssistantScreen platformAdmin />
  return (
    <section className="panel">
      <div className="empty-state">
        <h3>This page is not available</h3>
        <p>Choose a section from the platform menu.</p>
      </div>
    </section>
  )
}
