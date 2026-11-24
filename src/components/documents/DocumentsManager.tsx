// Sri Balaji Borewells - Document Image History
import React, { useState } from 'react';
import { UploadCloud, FileText, Image, Check, Search, Trash2, Eye, X, Download } from 'lucide-react';
import { DocumentRecord, DocumentCategory } from '../../types';
import { repository } from '../../services/repository';
import { formatINR } from '../../utils/depthCalculator';
import { useAuth } from '../../context/AuthContext';

const MAX_IMAGE_BYTES = 900 * 1024;
const MAX_SOURCE_IMAGE_BYTES = 20 * 1024 * 1024;

const readBlobAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Could not read the selected image.'));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(blob);
  });

const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Could not process the selected image.')),
      type,
      quality
    );
  });

const prepareArchiveImage = async (file: File, sourceType: 'image/jpeg' | 'image/png') => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const shouldCompress = file.size > MAX_IMAGE_BYTES || scale < 1;
  if (!shouldCompress) {
    bitmap.close();
    const extension = sourceType === 'image/png' ? '.png' : '.jpg';
    const fileName = `${file.name.replace(/\.[^.]+$/, '')}${extension}`;
    const storedFile = file.type === sourceType && fileName === file.name
      ? file
      : new File([file], fileName, { type: sourceType });
    return {
      file: storedFile,
      dataUrl: (await readBlobAsDataUrl(file)).replace(/^data:[^;]+;/, `data:${sourceType};`),
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('Image processing is unavailable in this browser.');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let outputType = sourceType;
  let outputBlob = await canvasToBlob(canvas, outputType, outputType === 'image/jpeg' ? 0.82 : undefined);
  if (outputBlob.size > MAX_IMAGE_BYTES && outputType === 'image/png') {
    outputType = 'image/jpeg';
  }
  if (outputType === 'image/jpeg' && outputBlob.size > MAX_IMAGE_BYTES) {
    for (const quality of [0.82, 0.72, 0.62, 0.52]) {
      outputBlob = await canvasToBlob(canvas, outputType, quality);
      if (outputBlob.size <= MAX_IMAGE_BYTES) break;
    }
  }
  if (outputBlob.size > MAX_IMAGE_BYTES) {
    throw new Error('This image is too large to store. Please choose a smaller image.');
  }

  const extension = outputType === 'image/png' ? '.png' : '.jpg';
  const fileName = `${file.name.replace(/\.[^.]+$/, '')}${extension}`;
  const storedFile = new File([outputBlob], fileName, { type: outputType });
  return {
    file: storedFile,
    dataUrl: await readBlobAsDataUrl(outputBlob),
  };
};

export const DocumentsManager: React.FC = () => {
  const { canDelete, currentUser } = useAuth();
  const [documents, setDocuments] = useState<DocumentRecord[]>(() => repository.getDocuments());
  const [viewingDocument, setViewingDocument] = useState<DocumentRecord | null>(null);
  const [activeTab, setActiveTab] = useState<'ALL' | 'MATERIALS' | 'FUEL' | 'REPAIRS' | 'UPLOAD'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Upload Form State
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('Materials');
  const [uploadAmount, setUploadAmount] = useState<number>(0);
  const [uploadDate, setUploadDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [uploadRemarks, setUploadRemarks] = useState('');
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [isProcessingImage, setIsProcessingImage] = useState(false);

  const refreshDocs = () => {
    setDocuments([...repository.getDocuments()]);
  };

  const filteredDocs = documents.filter(d => {
    const q = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !q ||
      d.title.toLowerCase().includes(q) ||
      (d.remarks && d.remarks.toLowerCase().includes(q)) ||
      d.fileName.toLowerCase().includes(q);

    if (activeTab === 'MATERIALS') return matchesSearch && d.category === 'Materials';
    if (activeTab === 'FUEL') return matchesSearch && d.category === 'Fuel';
    if (activeTab === 'REPAIRS') return matchesSearch && d.category === 'Repairs';

    return matchesSearch;
  });

  const handleDelete = (doc: DocumentRecord) => {
    if (!canDelete) {
      alert('Only the Owner can delete document files.');
      return;
    }
    const confirmed = window.confirm(`Delete document "${doc.title}"?`);
    if (!confirmed) return;

    repository.deleteDocument(doc.id, currentUser.name);
    refreshDocs();
  };

  const handleCreateDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadTitle.trim()) {
      alert('Please enter document title');
      return;
    }
    if (!selectedImage || !imageDataUrl) {
      setImageError('Choose a JPEG or PNG image to save this archive record.');
      return;
    }

    const newDoc: DocumentRecord = {
      id: `doc-${Date.now()}`,
      title: uploadTitle.trim(),
      category: uploadCategory,
      originalDocDate: uploadDate,
      uploadDate: new Date().toISOString().replace('T', ' ').substring(0, 16),
      amount: Number(uploadAmount) || 0,
      uploadedBy: currentUser.name,
      fileUrl: imageDataUrl,
      fileType: 'image',
      fileName: selectedImage.name,
      fileSize: selectedImage.size,
      remarks: uploadRemarks.trim(),
    };

    repository.saveDocument(newDoc, currentUser.name);
    if (!repository.getDocuments().some(document => document.id === newDoc.id)) {
      setImageError('The image could not be saved. Browser storage may be full; try a smaller image.');
      return;
    }

    // Reset Form
    setUploadTitle('');
    setUploadAmount(0);
    setUploadRemarks('');
    setSelectedImage(null);
    setImageDataUrl('');
    setImageError('');
    setActiveTab('ALL');
    refreshDocs();
  };

  const handleImageChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setSelectedImage(null);
    setImageDataUrl('');
    setImageError('');
    setIsProcessingImage(false);
    if (!file) return;

    const hasImageType = file.type === 'image/jpeg' || file.type === 'image/png';
    const hasImageExtension = /\.(jpe?g|png)$/i.test(file.name);
    if (!hasImageType && !hasImageExtension) {
      setImageError('Only JPEG and PNG images are supported.');
      event.target.value = '';
      return;
    }
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
      setImageError('Images must be 20 MB or smaller.');
      event.target.value = '';
      return;
    }

    const mimeType: 'image/jpeg' | 'image/png' = file.type === 'image/png' || (!hasImageType && /\.png$/i.test(file.name))
      ? 'image/png'
      : 'image/jpeg';
    setIsProcessingImage(true);
    try {
      const preparedImage = await prepareArchiveImage(file, mimeType);
      setSelectedImage(preparedImage.file);
      setImageDataUrl(preparedImage.dataUrl);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'Could not process the selected image.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-4 md:p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Document History</h1>
          <p className="text-xs text-slate-500">
            Store JPEG and PNG document images for reference. These records do not change bills, payments, or expenses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Search */}
          <div className="relative flex-1 md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search title, category, image..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <button
            onClick={() => setActiveTab('UPLOAD')}
            className="px-4 py-2 bg-[#191f2d] hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" /> Upload Document
          </button>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="flex border-b border-slate-200 bg-white rounded-t-2xl px-4 gap-2 overflow-x-auto text-xs font-bold">
        {([
          { id: 'ALL', label: `All Documents (${documents.length})` },
          { id: 'MATERIALS', label: 'Casing & Materials' },
          { id: 'FUEL', label: 'Fuel / Diesel' },
          { id: 'REPAIRS', label: 'Repairs & Maintenance' },
          { id: 'UPLOAD', label: '+ Upload New File' },
        ] as const).map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`py-3.5 px-3 border-b-2 flex items-center gap-2 transition-all whitespace-nowrap ${
              activeTab === tab.id
                ? 'border-[#191f2d] text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Upload Screen if Tab === 'UPLOAD' */}
      {activeTab === 'UPLOAD' && (
        <div className="bg-white rounded-b-2xl p-5 md:p-6 border border-slate-200 border-t-0 shadow-sm animate-in fade-in">
          <h2 className="text-base font-bold text-slate-900 mb-1">Add an Image to Document History</h2>
          <p className="text-xs text-slate-500 mb-4">
            Upload a JPEG or PNG image for archival reference only. Saving it does not affect bills, payments, or expenses.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.8fr)_minmax(250px,0.8fr)] gap-5">
          <form onSubmit={handleCreateDocument} className="space-y-4 min-w-0 text-xs">
            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Document Title / Item Description <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="e.g. Casing Pipes Delivery Slip, Highway Care Fuel Slip"
                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-sm text-slate-900 font-medium focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label htmlFor="document-image" className="block font-bold text-slate-700 uppercase mb-1">
                Image (JPEG or PNG) <span className="text-red-500">*</span>
              </label>
              <input
                id="document-image"
                type="file"
                accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                required={!selectedImage}
                onChange={handleImageChange}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs text-slate-900 file:mr-3 file:rounded-md file:border-0 file:bg-slate-200 file:px-3 file:py-1.5 file:font-semibold"
              />
              {selectedImage && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Selected: {selectedImage.name} ({Math.ceil(selectedImage.size / 1024)} KB)
                </p>
              )}
              {isProcessingImage && <p className="mt-1 text-[11px] text-slate-500">Preparing image for storage…</p>}
              {imageError && <p role="alert" className="mt-1 text-[11px] font-semibold text-red-600">{imageError}</p>}
              {imageDataUrl && (
                <img
                  src={imageDataUrl}
                  alt="Selected document preview"
                  className="mt-2 max-h-56 rounded-lg border border-slate-200 object-contain"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Category</label>
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs font-semibold text-slate-900"
                >
                  <option value="Materials">Materials &amp; Casing</option>
                  <option value="Fuel">Fuel (Diesel / Oil)</option>
                  <option value="Transport">Transport &amp; Toll</option>
                  <option value="Repairs">Repairs &amp; Spares</option>
                  <option value="Welding">Welding Gas &amp; Rods</option>
                  <option value="Equipment">Equipment &amp; Bits</option>
                  <option value="Other">Other Expenses</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Amount (₹)</label>
                <input
                  type="number"
                  value={uploadAmount}
                  onChange={(e) => setUploadAmount(Number(e.target.value))}
                  placeholder="e.g. 14720"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs font-mono font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Bill / Doc Date</label>
                <input
                  type="date"
                  value={uploadDate}
                  onChange={(e) => setUploadDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-900"
                />
              </div>
            </div>

            {/* Remarks */}
            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">Remarks</label>
              <input
                type="text"
                value={uploadRemarks}
                onChange={(e) => setUploadRemarks(e.target.value)}
                placeholder="Optional notes or supplier name"
                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-900"
              />
            </div>

            <div className="pt-3 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('ALL')}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!selectedImage || !imageDataUrl || isProcessingImage}
                className="px-5 py-2.5 bg-[#191f2d] hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 text-white font-bold rounded-xl shadow flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" /> Save Document to Vault
              </button>
            </div>
          </form>

          <aside className="space-y-4">
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">Latest Archived Image</h3>
              </div>
              {documents[0] ? (
                <button
                  type="button"
                  onClick={() => setViewingDocument(documents[0])}
                  className="block w-full text-left hover:bg-slate-50"
                  aria-label={`View ${documents[0].title}`}
                >
                  <img src={documents[0].fileUrl} alt={documents[0].title} className="h-40 w-full bg-slate-100 object-cover" />
                  <div className="p-3.5">
                    <div className="truncate text-xs font-bold text-slate-900">{documents[0].title}</div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span className="truncate">{documents[0].category} · {documents[0].originalDocDate}</span>
                      <span className="shrink-0 font-semibold text-slate-700">{formatINR(documents[0].amount)}</span>
                    </div>
                  </div>
                </button>
              ) : (
                <div className="flex min-h-40 flex-col items-center justify-center p-5 text-center">
                  <Image className="mb-2 h-8 w-8 text-slate-300" />
                  <p className="text-xs font-semibold text-slate-700">No saved field documents yet</p>
                  <p className="mt-1 text-[10px] text-slate-500">Saved receipts and photographs will appear here.</p>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900">Recent Field Slips</h3>
                <span className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Latest</span>
              </div>
              {documents.length ? (
                <div className="space-y-2">
                  {documents.slice(0, 3).map(document => (
                    <button
                      key={document.id}
                      type="button"
                      onClick={() => setViewingDocument(document)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg bg-slate-50 p-2.5 text-left hover:bg-slate-100"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-semibold text-slate-800">{document.title}</div>
                        <div className="mt-0.5 text-[10px] text-slate-500">{document.category} · {document.originalDocDate}</div>
                      </div>
                      <span className="shrink-0 text-[11px] font-bold text-slate-700">{formatINR(document.amount)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">There are no recent documents to show.</p>
              )}
            </section>
          </aside>
          </div>
        </div>
      )}

      {/* Documents Grid */}
      {activeTab !== 'UPLOAD' && (
        <div className="bg-white rounded-b-2xl p-5 border border-slate-200 border-t-0 shadow-sm">
          {filteredDocs.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <FileText className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-semibold">No documents found in this section.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDocs.map(doc => (
                <div
                  key={doc.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:border-slate-400 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => setViewingDocument(doc)}
                    aria-label={`View image and details for ${doc.title}`}
                    className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-slate-100 text-slate-800">
                        {doc.category}
                      </span>
                      <span className="max-w-[65%] truncate text-[10px] text-slate-500">{doc.fileName}</span>
                    </div>

                    {/* Preview Image */}
                    <div className="relative h-36 rounded-xl overflow-hidden mb-3 bg-slate-100 border border-slate-200">
                      <img
                        src={doc.fileUrl}
                        alt={doc.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute bottom-2 right-2 px-2 py-0.5 bg-black/70 backdrop-blur-sm text-white font-mono font-bold text-xs rounded">
                        {formatINR(doc.amount)}
                      </div>
                      <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/70 px-2 py-1 text-[10px] font-bold text-white">
                        <Eye className="h-3 w-3" /> View details
                      </div>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 leading-tight mb-1">
                      {doc.title}
                    </h3>

                    <div className="text-[11px] text-slate-500 space-y-0.5">
                      <p>📅 Doc Date: {doc.originalDocDate}</p>
                      <p>Uploaded by: {doc.uploadedBy}</p>
                      {doc.remarks && <p className="italic">"{doc.remarks}"</p>}
                    </div>
                  </button>

                  {/* Actions */}
                  <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3 text-xs">
                    {canDelete && (
                      <button
                        onClick={() => handleDelete(doc)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                        title="Delete Document"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {viewingDocument && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
              onClick={() => setViewingDocument(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="document-history-detail-title"
                className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
                onClick={event => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-4">
                  <div className="min-w-0">
                    <h2 id="document-history-detail-title" className="truncate text-base font-bold text-slate-900">
                      {viewingDocument.title}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">{viewingDocument.category} · {viewingDocument.fileName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingDocument(null)}
                    aria-label="Close document details"
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-[minmax(0,1.5fr)_minmax(220px,0.8fr)]">
                  <div className="flex min-h-64 items-center justify-center rounded-xl bg-slate-100 p-2">
                    <img
                      src={viewingDocument.fileUrl}
                      alt={viewingDocument.title}
                      className="max-h-[65vh] max-w-full object-contain"
                    />
                  </div>
                  <dl className="space-y-3 text-xs">
                    <div>
                      <dt className="font-bold uppercase text-slate-500">Document date</dt>
                      <dd className="mt-0.5 text-slate-900">{viewingDocument.originalDocDate}</dd>
                    </div>
                    <div>
                      <dt className="font-bold uppercase text-slate-500">Saved on</dt>
                      <dd className="mt-0.5 text-slate-900">{viewingDocument.uploadDate}</dd>
                    </div>
                    <div>
                      <dt className="font-bold uppercase text-slate-500">Uploaded by</dt>
                      <dd className="mt-0.5 text-slate-900">{viewingDocument.uploadedBy}</dd>
                    </div>
                    <div>
                      <dt className="font-bold uppercase text-slate-500">Amount on record</dt>
                      <dd className="mt-0.5 text-slate-900">{formatINR(viewingDocument.amount)}</dd>
                    </div>
                    <div>
                      <dt className="font-bold uppercase text-slate-500">Image size</dt>
                      <dd className="mt-0.5 text-slate-900">{Math.ceil(viewingDocument.fileSize / 1024)} KB</dd>
                    </div>
                    {viewingDocument.remarks && (
                      <div>
                        <dt className="font-bold uppercase text-slate-500">Remarks</dt>
                        <dd className="mt-0.5 whitespace-pre-wrap text-slate-900">{viewingDocument.remarks}</dd>
                      </div>
                    )}
                  </dl>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 p-4">
                  <a
                    href={viewingDocument.fileUrl}
                    download={viewingDocument.fileName}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#191f2d] px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Download className="h-4 w-4" /> Download Image
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
