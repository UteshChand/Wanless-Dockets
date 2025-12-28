
// frontend/src/App.jsx
import { useEffect, useMemo, useState } from 'react';
import { fetchRows, createRow, updateRow, deleteRow, uploadFile } from './api';
import { jsPDF } from 'jspdf';
import './index.css';

const BIN_OPTIONS = [
  '',
  'Gate 15 GW Compactor',
  'Gate 15 C Compactor',
  'Stadium GW Compactor',
  'Event Compactor',
  '15m Skip Bin',
  '30m Skip Bin'
];

function App() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusText, setStatusText] = useState('All changes saved');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [sortBy, setSortBy] = useState(null);
  const [controlsVisible, setControlsVisible] = useState({}); // { [rowId]: boolean }

  // Inline viewer modal state
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerUrl, setViewerUrl] = useState(null);
  const [viewerType, setViewerType] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const data = await fetchRows();
        const safeRows = Array.isArray(data) ? data : [];
        setRows(safeRows);
        const initialVisibility = {};
        safeRows.forEach((r) => {
          if (r && typeof r.id !== 'undefined') initialVisibility[r.id] = false;
        });
        setControlsVisible(initialVisibility);
      } catch (err) {
        console.error('Failed to fetch rows', err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Years for toolbar
  const yearOptions = useMemo(() => {
    const years = new Set();
    rows.forEach((r) => {
      const y = r?.date?.slice(0, 4);
      if (y) years.add(y);
    });
    return Array.from(years).sort();
  }, [rows]);

  // Update service type options based on bin
  const buildServiceTypes = (binValue) => {
    const base = [''];
    const v = binValue || '';
    if (v === '15m Skip Bin' || v === '30m Skip Bin') {
      return [...base, 'Deliver', 'Pickup'];
    } else if (v.includes('Compactor')) {
      return [...base, 'Deliver', 'Pickup', 'Pickup & Deliver'];
    }
    return base;
  };

  const applyFilter = (list) => {
    return list.filter((r) => {
      const date = r?.date || '';
      if (!date) return true;
      const y = date.slice(0, 4);
      const m = date.slice(5, 7);
      const yearMatch = !filterYear || y === filterYear;
      const monthMatch = !filterMonth || m === filterMonth;
      return yearMatch && monthMatch;
    });
  };

  const applySort = (list) => {
    if (!sortBy) return list;
    const arr = [...list];
    arr.sort((a, b) => {
      if (sortBy === 'date') return (a?.date || '').localeCompare(b?.date || '');
      if (sortBy === 'event')
        return (a?.event || '').toLowerCase().localeCompare((b?.event || '').toLowerCase());
      return 0;
    });
    return arr;
  };

  const visibleRows = applySort(applyFilter(rows));

  // UI helpers
  const setAutosave = (msg = 'Saving...') => {
    setStatusText(msg);
    if (msg === 'Saving...') {
      setTimeout(() => setStatusText('All changes saved'), 500);
    }
  };

  /**
   * ===== Helpers for image -> PDF conversion =====
   */
  const readFileAsDataURL = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const loadImage = (dataUrl) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = dataUrl;
    });

  // Convert any image dataURL to a JPEG dataURL via canvas (handles webp, gif, etc.)
  const toJpegDataUrl = async (dataUrl) => {
    const img = await loadImage(dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    // Quality 0.92 is a good compromise
    return canvas.toDataURL('image/jpeg', 0.92);
  };

  /**
   * Convert an image File to a single-page A4 PDF File using jsPDF.
   * Selects page orientation based on image aspect ratio and scales image with margin.
   */
  const imageFileToPdfBlob = async (file) => {
    const dataUrl = await readFileAsDataURL(file);
    // Decide image encoding for addImage
    const isPng = file.type?.toLowerCase() === 'image/png';
    const imageDataUrl = isPng ? dataUrl : await toJpegDataUrl(dataUrl);
    const format = isPng ? 'PNG' : 'JPEG';

    // Get image dimensions
    const img = await loadImage(imageDataUrl);
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    const imgRatio = imgW / imgH;

    // Choose orientation based on aspect ratio
    const orientation = imgRatio >= 1 ? 'l' : 'p'; // landscape if wider than tall

    // Create A4 PDF (points)
    const doc = new jsPDF(orientation, 'pt', 'a4');
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // Margins and max render size
    const margin = 24; // pts
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;

    // Scale image to fit
    const scale = Math.min(maxW / imgW, maxH / imgH);
    const renderW = imgW * scale;
    const renderH = imgH * scale;

    // Center image
    const x = (pageW - renderW) / 2;
    const y = (pageH - renderH) / 2;

    // Add image to PDF
    doc.addImage(imageDataUrl, format, x, y, renderW, renderH);

    // Output a Blob
    const blob = doc.output('blob');
    // Construct a proper File with .pdf extension
    const pdfName = (file.name || 'attachment').replace(/\.[^.]+$/i, '') + '.pdf';
    const pdfFile = new File([blob], pdfName, { type: 'application/pdf' });

    return pdfFile;
  };

  // Handlers
  const handleAddRow = async () => {
    const newRow = await createRow({
      savedState: 'locked',
      date: '',
      event: '',
      bin: '',
      serviceType: '',
      comments: '',
      fileUrl: null,
      fileType: null
    });
    setRows((prev) => [...prev, newRow]);
    setControlsVisible((prev) => ({ ...prev, [newRow.id]: false }));
  };

  const handleDeleteRow = async (id) => {
    await deleteRow(id);
    setRows((prev) => prev.filter((r) => r.id !== id));
    setControlsVisible((prev) => {
      const { [id]: _, ...rest } = prev;
      return rest;
    });
  };

  // Show/hide controls via checkbox; lock row if unchecked while editing
  const toggleRowOptions = (id, checked) => {
    setControlsVisible((prev) => ({ ...prev, [id]: checked }));

    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const updated = { ...row };

    if (!checked && updated.savedState === 'editing') {
      updated.savedState = 'locked';
      updateRow(id, updated).then((res) => {
        setRows((prev) => prev.map((r) => (r.id === id ? res : r)));
        setAutosave();
      });
    }
  };

  const enableEdit = (id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const payload = { ...row, savedState: 'editing' };
    updateRow(id, payload).then((res) => {
      setRows((prev) => prev.map((r) => (r.id === id ? res : r)));
      setAutosave();
    });
  };

  const saveRowState = (id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const payload = { ...row, savedState: 'saved' };
    updateRow(id, payload).then((res) => {
      setRows((prev) => prev.map((r) => (r.id === id ? res : r)));
      setAutosave();
      setControlsVisible((prev) => ({ ...prev, [id]: false }));
    });
  };

  const updateField = (id, field, value) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const payload = { ...row, [field]: value };
    setAutosave();
    updateRow(id, payload).then((res) => {
      setRows((prev) => prev.map((r) => (r.id === id ? res : r)));
      setAutosave('All changes saved');
    });
  };

  const handleFileUpload = async (id, file) => {
    if (!file) return;

    let fileToUpload = file;

    // If image, convert to PDF first
    if (file.type && file.type.startsWith('image/')) {
      try {
        fileToUpload = await imageFileToPdfBlob(file);
      } catch (err) {
        console.error('Image → PDF conversion failed; uploading original image', err);
        // Fallback: keep original image if conversion fails
        fileToUpload = file;
      }
    }

    // Upload (backend returns { fileUrl, fileType })
    const uploaded = await uploadFile(fileToUpload);

    // Persist to row
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const payload = {
      ...row,
      fileUrl: uploaded.fileUrl,
      fileType: uploaded.fileType, // 'application/pdf' for converted images
    };
    updateRow(id, payload).then((res) => {
      setRows((prev) => prev.map((r) => (r.id === id ? res : r)));
      setAutosave();
    });
  };

  // Remove file attachment (clear fileUrl/fileType)
  const handleRemoveFile = async (id) => {
    const row = rows.find((r) => r.id === id);
    if (!row || !row.fileUrl) return;

    const confirmDelete = window.confirm('Remove the attached file from this row?');
    if (!confirmDelete) return;

    const payload = { ...row, fileUrl: null, fileType: null };
    setAutosave('Saving...');
    updateRow(id, payload).then((res) => {
      setRows((prev) => prev.map((r) => (r.id === id ? res : r)));
      setAutosave('All changes saved');
    });
  };

  /**
   * Resolve file URL:
   * - If it's absolute (http/https), return as-is.
   * - If it's relative like "/uploads/...", build absolute to backend origin (default localhost:5000).
   */
  const getAbsoluteFileUrl = (fileUrl) => {
    if (!fileUrl) return null;

    try {
      // Absolute URL?
      const u = new URL(fileUrl);
      return u.href;
    } catch {
      // Not absolute → normalize relative "/uploads/..." to backend origin
      const isUploadsPath = fileUrl.startsWith('/uploads/');
      if (isUploadsPath) {
        const backendOrigin = `${window.location.protocol}//${window.location.hostname}:5000`;
        return `${backendOrigin}${fileUrl}`;
      }
      // Fallback: relative to current origin
      return new URL(fileUrl, window.location.origin).href;
    }
  };

  const exportPDF = () => {
    const doc = new jsPDF('p', 'pt', 'a4');
    let y = 40;
    doc.setFontSize(14);
    doc.text('Wanless Compactors & Skip Bins Service', 40, y);
    y += 20;

    visibleRows.forEach((row, i) => {
      const date = row?.date || '';
      const event = row?.event || '';
      const bin = row?.bin || '';
      const service = row?.serviceType || '';
      const comments = row?.comments || '';
      doc.setFontSize(10);
      doc.text(`${i + 1}. ${date} | ${event} | ${bin} | ${service} | ${comments}`, 40, y);
      y += 15;
      if (y > 780) {
        doc.addPage();
        y = 40;
      }
    });

    doc.save('Wanless_Service_Report.pdf');
  };

  // Open inline viewer modal
  const openInlineViewer = (fileUrl, fileType) => {
    const absoluteUrl = getAbsoluteFileUrl(fileUrl);
    if (!absoluteUrl) return;
    setViewerUrl(absoluteUrl);
    setViewerType(fileType || '');
    setViewerOpen(true);
  };

  const closeViewer = () => {
    setViewerOpen(false);
    setViewerUrl(null);
    setViewerType(null);
  };

  return (
    <div id="pageHeader">
      <h2>Wanless Compactors and Skip Bins Service</h2>

      {/* Toolbar */}
      <div id="toolbar">
        {/* Left group: Month, Year, Sort by Date (same line) */}
        <div className="toolbar-group">
          <select
            id="filterMonth"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
          >
            <option value="">All Months</option>
            <option value="01">January</option>
            <option value="02">February</option>
            <option value="03">March</option>
            <option value="04">April</option>
            <option value="05">May</option>
            <option value="06">June</option>
            <option value="07">July</option>
            <option value="08">August</option>
            <option value="09">September</option>
            <option value="10">October</option>
            <option value="11">November</option>
            <option value="12">December</option>
          </select>

          <select
            id="filterYear"
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
          >
            <option value="">All Years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <button onClick={() => setSortBy('date')}>Sort by Date</button>
        </div>

        {/* Right group: Other actions */}
        <div className="toolbar-actions">
          <button onClick={() => setSortBy('event')}>Sort by Event</button>
          <button className="actionBtn" onClick={exportPDF}>
            Export PDF
          </button>
          <button className="actionBtn" onClick={handleAddRow}>
            Add Row
          </button>
        </div>
      </div>

      {loading ? (
        <p>Loading...</p>
      ) : (
        <div className="tableWrap">
          <table id="serviceTable">
            <thead>
              <tr>
                <th>#</th>
                <th>Select</th>
                <th>Date</th>
                <th>Event Name</th>
                <th>Compactor or Bin</th>
                <th>Service Type</th>
                <th>Docket (File/Photo → PDF)</th>
                <th>Comments</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, idx) => {
                const serviceOptions = buildServiceTypes(row?.bin);
                const isEditing = row?.savedState === 'editing';
                const isSaved = row?.savedState === 'saved';
                const rowClass = isEditing ? 'row-editing' : isSaved ? 'row-saved' : '';

                const absoluteUrl = getAbsoluteFileUrl(row?.fileUrl);

                return (
                  <tr key={row.id} className={rowClass}>
                    <td>{idx + 1}</td>

                    <td>
                      <input
                        type="checkbox"
                        onChange={(e) => toggleRowOptions(row.id, e.target.checked)}
                        checked={!!controlsVisible[row.id]}
                      />
                      {controlsVisible[row.id] && (
                        <div
                          className="rowControls"
                          style={{ display: 'inline-flex', gap: '8px', marginLeft: '8px' }}
                        >
                          <button className="editBtn" onClick={() => enableEdit(row.id)}>
                            Edit
                          </button>
                          <button className="saveBtn" onClick={() => saveRowState(row.id)}>
                            Save
                          </button>
                          <button className="deleteBtn" onClick={() => handleDeleteRow(row.id)}>
                            Delete
                          </button>
                        </div>
                      )}
                    </td>

                    <td>
                      <input
                        type="date"
                        value={row?.date || ''}
                        disabled={!isEditing}
                        onChange={(e) => updateField(row.id, 'date', e.target.value)}
                      />
                    </td>

                    <td>
                      <input
                        type="text"
                        value={row?.event || ''}
                        disabled={!isEditing}
                        onChange={(e) => updateField(row.id, 'event', e.target.value)}
                      />
                    </td>

                    <td>
                      <select
                        value={row?.bin || ''}
                        disabled={!isEditing}
                        onChange={(e) => {
                          const newBin = e.target.value;
                          updateField(row.id, 'bin', newBin);
                          // reset serviceType if not valid for the bin
                          const valid = buildServiceTypes(newBin);
                          if (!valid.includes(row.serviceType)) {
                            updateField(row.id, 'serviceType', '');
                          }
                        }}
                      >
                        {BIN_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt || '---Select---'}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td>
                      <select
                        className="serviceType"
                        value={row?.serviceType || ''}
                        disabled={!isEditing}
                        onChange={(e) => updateField(row.id, 'serviceType', e.target.value)}
                      >
                        {serviceOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt || '---Select---'}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td>
                      {/* File attach / preview */}
                      <input
                        type="file"
                        accept="image/*,.pdf,.doc,.docx"
                        disabled={!isEditing}
                        onChange={(e) => handleFileUpload(row.id, e.target.files?.[0])}
                      />
                      <div className="preview">
                        {row?.fileUrl && row?.fileType?.startsWith?.('image/') && (
                          <img src={absoluteUrl} alt="preview" />
                        )}
                        {row?.fileUrl && !row?.fileType?.startsWith?.('image/') && (
                          <span>File attached</span>
                        )}
                      </div>

                      {/* Open + Delete actions */}
                      {row?.fileUrl && absoluteUrl && (
                        <>
                          <button
                            type="button"
                            className="pdfLink asButton"
                            onClick={() => openInlineViewer(row.fileUrl, row.fileType)}
                          >
                            Open File
                          </button>
                          {isEditing && (
                            <button
                              type="button"
                              className="deleteFileBtn"
                              onClick={() => handleRemoveFile(row.id)}
                            >
                              Delete Attached File
                            </button>
                          )}
                        </>
                      )}
                    </td>

                    <td>
                      <textarea
                        placeholder="Enter comments..."
                        value={row?.comments || ''}
                        disabled={!isEditing}
                        onChange={(e) => updateField(row.id, 'comments', e.target.value)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inline Viewer Modal */}
      {viewerOpen && (
        <div className="viewerOverlay" onClick={closeViewer} role="dialog" aria-modal="true">
          <div className="viewerContainer" onClick={(e) => e.stopPropagation()}>
            <div className="viewerHeader">
              <span>Attached File Preview{viewerUrl ? ` — ${viewerUrl.split('/').pop()}` : ''}</span>
              <div style={{ display: 'flex', gap: '8px' }}>
                {viewerUrl && (
                  <a
                    href={viewerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="downloadLink"
                    style={{ padding: '6px 10px', fontSize: '13px' }}
                  >
                    Open in new tab
                  </a>
                )}
                <button type="button" className="viewerCloseBtn" onClick={closeViewer}>✕</button>
              </div>
            </div>

            <div className="viewerBody">
              {viewerType === 'application/pdf' ? (
                // Append zoom/fit parameters to PDF URL to show the full page
                <iframe
                  title="PDF preview"
                  src={`${viewerUrl}#zoom=page-fit&view=FitH`}
                  className="viewerFrame"
                />
              ) : viewerType?.startsWith?.('image/') ? (
                <img src={viewerUrl} alt="Attached file" className="viewerImage" />
              ) : (
                <div className="viewerFallback">
                  <p>Cannot preview this file type here.</p>
                  <a href={viewerUrl} target="_blank" rel="noopener noreferrer" className="downloadLink">
                    Download / Open in new tab
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div id="autosaveStatus">{statusText}</div>
    </div>
  );
}

export default App;