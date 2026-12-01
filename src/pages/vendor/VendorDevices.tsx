import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../../components/DashboardLayout';
import PageHeader from '../../components/PageHeader';
import DataTable from '../../components/DataTable';
import StatusBadge from '../../components/StatusBadge';
import MetricStrip from '../../components/MetricStrip';
import Button from '../../components/ui/Button';
import OnboardModal from '../../components/OnboardModal';
import { NameCell, AttributeCell, MonoCell, RowAction, relativeTime } from '../../components/tableCells';
import { Customer, Device } from '../../types/database.types';
import { useApiList } from '../../hooks/useApiList';
import { DEVICE_FIELDS, createDevice } from '../../lib/onboarding';
import { IconPlus, IconRack, IconLocation } from '../../components/icons';
import { ONLINE_WINDOW_MS } from '../../services/deviceData/liveAdapters';

const isOnline = (lastSeenAt: string | null) =>
  lastSeenAt ? Date.now() - new Date(lastSeenAt).getTime() < ONLINE_WINDOW_MS : false;

export default function VendorDevices() {
  const navigate = useNavigate();
  const { rows: devices, setRows: setDevices, error } = useApiList<Device>('/api/devices');
  // The API returns only this vendor's customers, so the picker cannot reach anyone else's.
  const { rows: customers } = useApiList<Customer>('/api/customers');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const customerOptions = useMemo(() => customers.map((c) => ({ id: c.id, name: c.name, meta: c.code })), [customers]);

  const columns = [
    {
      header: 'Device',
      accessor: (row: Device) => <NameCell name={row.name} code={row.device_identifier} />,
    },
    {
      header: 'Customer',
      accessor: (row: Device) => <MonoCell>{row.customer_name ?? '—'}</MonoCell>,
    },
    {
      header: 'Location',
      accessor: (row: Device) => <AttributeCell icon={IconLocation}>{row.location ?? '—'}</AttributeCell>,
    },
    {
      header: 'Last seen',
      accessor: (row: Device) => <MonoCell>{relativeTime(row.last_seen_at)}</MonoCell>,
      compact: true as const,
    },
    {
      header: 'Status',
      accessor: (row: Device) => <StatusBadge lastSeenAt={row.last_seen_at} status={row.status} />,
      compact: true as const,
    },
    {
      header: '',
      accessor: (row: Device) => (
        <RowAction label="Open" onClick={() => navigate(`/vendor/devices/${row.id}`)} />
      ),
      align: 'right' as const,
      compact: true as const,
    },
  ];

  const online = devices.filter((d) => isOnline(d.last_seen_at)).length;

  return (
    <DashboardLayout>
      <PageHeader
        eyebrow="Vendor portal"
        title="Devices"
        description="Units installed at your customers' sites. Select a device to open its monitoring workspace."
        actions={
          <Button variant="primary" icon={IconPlus} onClick={() => setIsModalOpen(true)}>
            Register device
          </Button>
        }
      />

      <MetricStrip
        className="mb-5"
        items={[
          { label: 'Devices', value: devices.length, icon: IconRack },
          { label: 'Reporting', value: online, tone: 'ok' },
          {
            label: 'Not reporting',
            value: devices.length - online,
            tone: online === devices.length ? 'default' : 'crit',
          },
        ]}
      />

      <DataTable
        columns={columns}
        data={devices}
        searchPlaceholder="Search devices…"
        onRowClick={(row) => navigate(`/vendor/devices/${row.id}`)}
        emptyTitle="No devices registered"
        emptyHint="Register a device against one of your customers to begin collecting telemetry."
      />

      {error && <p role="alert" className="mt-4 text-[13px] text-crit-ink">{error}</p>}

      <OnboardModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Register device"
        description="Telemetry is matched to this device by the IMEI of its LTE module."
        submitLabel="Register device"
        fields={DEVICE_FIELDS}
        parent={{ label: 'Customer', options: customerOptions, emptyHint: 'Add a customer first — every device belongs to one.' }}
        onCreate={async (values, customerId) => {
          const device = await createDevice(values, customerId);
          setDevices((prev) => [device, ...prev]);
          return null;
        }}
      />
    </DashboardLayout>
  );
}
