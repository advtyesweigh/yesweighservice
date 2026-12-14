import React from 'react';
import { PRINT_HELPER_DOWNLOAD_PATH } from '../../lib/localPrinterPrint';

type Props = {
  className?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
};

/** Shown when this browser cannot see the loopback print helper. */
export const PrintHelperInstallHint: React.FC<Props> = ({
  className = 'text-muted text-sm',
  leading,
  trailing,
}) => (
  <div className={className} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.65rem' }}>
    <p style={{ margin: 0 }}>
      {leading ? <>{leading} </> : null}
      Install the YesWeigh Print Helper once on this computer. It starts with Windows and sends labels to the shop printer.
      Unzip the download, open the folder, and double-click Install.
      If Chrome asks to look for devices on the local network, choose Allow.
      {trailing ? <> {trailing}</> : null}
    </p>
    <a
      className="btn btn-primary btn-sm"
      href={PRINT_HELPER_DOWNLOAD_PATH}
      download="YesWeighPrintHelper.zip"
      style={{ textDecoration: 'none' }}
    >
      Download Print Helper
    </a>
  </div>
);
