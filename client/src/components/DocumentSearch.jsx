import React, { useState, useEffect } from 'react';
import {
  FileSearch,
  Search,
  FileText,
  Calendar,
  Building,
  User,
  FileDown,
  Layers,
  ArrowRight,
  Receipt,
  ShoppingBag,
  ExternalLink,
  RotateCcw
} from 'lucide-react';
import { formatCurrency, formatDate, exportDocumentPDF } from '../utils/pdfExport';

export default function DocumentSearch({ settings, onViewDocumentDetail, initialSearchDoc = '' }) {
  const currency = settings?.currency_symbol || '₹';
  const [searchTerm, setSearchTerm] = useState(initialSearchDoc);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedDocDetails, setSelectedDocDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const fetchDocuments = async (term = '') => {
    try {
      setLoading(true);
      const res = await fetch(`/api/documents?q=${encodeURIComponent(term)}`);
      const data = await res.json();
      setDocuments(data);
    } catch (err) {
      console.error('Error fetching documents:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocuments(searchTerm);
  }, [searchTerm]);

  const handleSelectDocument = async (docName, docType) => {
    try {
      setLoadingDetails(true);
      const res = await fetch(`/api/documents/${encodeURIComponent(docName)}?type=${docType}`);
      const data = await res.json();
      setSelectedDocDetails(data);
    } catch (err) {
      console.error('Error fetching document details:', err);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleExportDoc = () => {
    if (!selectedDocDetails || !selectedDocDetails.items) return;
    exportDocumentPDF(
      selectedDocDetails.document_name,
      selectedDocDetails.doc_type,
      selectedDocDetails.items,
      settings
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center space-x-2">
          <FileSearch className="w-6 h-6 text-indigo-600" />
          <span>Document & Bill Explorer</span>
        </h1>
        <p className="text-slate-500 text-sm mt-1">
          Search any document name, invoice number, or purchase bill anytime to inspect all items and export bill PDFs.
        </p>
      </div>

      {/* Search Input Box */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-indigo-500" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Type document name (e.g. BILL-OCT-4412, SUP-INV-2024-089, CASH-MEMO-101)..."
            className="w-full pl-11 pr-10 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white text-slate-900 font-medium"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Side: Document List (5 cols) */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 px-1">
            <span>FOUND DOCUMENTS ({documents.length})</span>
            {loading && <span className="text-indigo-600 animate-pulse">Searching...</span>}
          </div>

          <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
            {documents.length > 0 ? (
              documents.map((doc, idx) => {
                const isSelected =
                  selectedDocDetails?.document_name === doc.document_name &&
                  selectedDocDetails?.doc_type === doc.doc_type;
                const isPurchase = doc.doc_type === 'Purchase';

                return (
                  <div
                    key={idx}
                    onClick={() => handleSelectDocument(doc.document_name, doc.doc_type)}
                    className={`p-4 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/70 border-indigo-300 shadow-sm ring-1 ring-indigo-400'
                        : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center space-x-2">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                            isPurchase ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {isPurchase ? <ShoppingBag className="w-4 h-4" /> : <Receipt className="w-4 h-4" />}
                        </div>
                        <div>
                          <span className="font-mono font-bold text-slate-900 text-sm block">
                            {doc.document_name}
                          </span>
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wider ${
                              isPurchase ? 'text-emerald-700' : 'text-blue-700'
                            }`}
                          >
                            {doc.doc_type} Document
                          </span>
                        </div>
                      </div>

                      <span className="text-sm font-bold text-slate-900">
                        {formatCurrency(doc.total_amount, currency)}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                      <span className="truncate max-w-[180px]">
                        {doc.party_name ? doc.party_name : 'No party specified'}
                      </span>
                      <span>
                        {doc.item_count} {doc.item_count === 1 ? 'item' : 'items'} • {formatDate(doc.doc_date)}
                      </span>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="bg-white p-8 rounded-xl border border-slate-200 text-center text-slate-400">
                <FileSearch className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                <p className="text-sm font-medium">No documents match '{searchTerm}'.</p>
                <p className="text-xs text-slate-400 mt-1">Try another search term or clear the filter.</p>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Selected Document Breakdown (7 cols) */}
        <div className="lg:col-span-7">
          {selectedDocDetails ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
              {/* Document Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-200 gap-3">
                <div>
                  <div className="flex items-center space-x-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${
                        selectedDocDetails.doc_type === 'Purchase'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {selectedDocDetails.doc_type} Bill
                    </span>
                    <span className="text-xs text-slate-400">
                      {selectedDocDetails.items.length} Items Listed
                    </span>
                  </div>
                  <h2 className="text-xl font-mono font-bold text-slate-900 mt-1">
                    {selectedDocDetails.document_name}
                  </h2>
                </div>

                <button
                  onClick={handleExportDoc}
                  className="inline-flex items-center space-x-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors self-start sm:self-auto"
                >
                  <FileDown className="w-4 h-4 text-emerald-400" />
                  <span>Download Bill PDF</span>
                </button>
              </div>

              {/* Items List Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-100">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Item Description</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-3 text-right">
                        {selectedDocDetails.doc_type === 'Purchase' ? 'Purchase Rate' : 'Sold Rate'}
                      </th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedDocDetails.items.map((it, i) => {
                      const rate =
                        selectedDocDetails.doc_type === 'Purchase' ? it.purchase_price : it.sold_rate;
                      const total =
                        selectedDocDetails.doc_type === 'Purchase'
                          ? it.total_purchase_amount
                          : it.total_sale_amount;

                      return (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td className="py-3 px-3 text-slate-400">{i + 1}</td>
                          <td className="py-3 px-3">
                            <span className="font-semibold text-slate-900 block">{it.item_name}</span>
                            {it.category && (
                              <span className="text-[11px] text-slate-400">{it.category}</span>
                            )}
                            {it.notes && (
                              <span className="text-[11px] text-slate-400 italic block">{it.notes}</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-medium text-slate-700 whitespace-nowrap">
                            {it.quantity} {it.unit || 'Pcs'}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-slate-800 whitespace-nowrap">
                            {formatCurrency(rate, currency)}
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                            {formatCurrency(total, currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                    <tr>
                      <td colSpan="4" className="py-3 px-3 text-right uppercase tracking-wider text-xs">
                        Grand Total:
                      </td>
                      <td className="py-3 px-3 text-right text-sm text-emerald-700 font-extrabold whitespace-nowrap">
                        {formatCurrency(
                          selectedDocDetails.items.reduce((acc, cur) => {
                            const val =
                              selectedDocDetails.doc_type === 'Purchase'
                                ? cur.total_purchase_amount
                                : cur.total_sale_amount;
                            return acc + (Number(val) || 0);
                          }, 0),
                          currency
                        )}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center text-slate-400">
              <FileText className="w-10 h-10 mx-auto text-slate-300 mb-3" />
              <p className="text-base font-semibold text-slate-700">Select any document from the left list</p>
              <p className="text-xs text-slate-400 mt-1">
                You can review the itemized breakdown, rates, and download a printable PDF bill.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
