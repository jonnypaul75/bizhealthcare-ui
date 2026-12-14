import { useEffect, useState } from 'react'
import { JsonRecord } from '../../api'
import { errorMessage, formatDay, initials, money, text } from '../../format'
import { lookupLabel, lookupStatusClass } from '../../lookups'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { useRoute } from '../../routing'
import { Directory, useRows } from './support'

export function AdminsScreen() {
  const records = useRows('/api/PlatformAdmins')
  return (
    <Directory records={records} count={records.rows.length} eyebrow="ACCESS" title="Platform admins" emptyTitle="No admins yet" emptyCopy="Platform staff who can sign in without a tenant appear here.">
      {records.rows.map((admin) => {
        const name = text(admin.fullName, 'Unnamed admin')
        return (
          <div className="contact-row" key={text(admin.platformAdminId)}>
            <div className="contact-avatar">{initials(name)}</div>
            <div className="contact-main"><strong>{name}</strong><span>{text(admin.email)}</span></div>
            <div className="contact-detail">{admin.isActive === true ? 'Can sign in' : 'Sign-in disabled'}<small>Platform staff</small></div>
            <div className="contact-status"><span className={lookupStatusClass('record.state', admin.isActive === true ? 1 : 2)}>{lookupLabel('record.state', admin.isActive === true ? 1 : 2)}</span></div>
          </div>
        )
      })}
    </Directory>
  )
}
