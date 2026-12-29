import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { canNavigateBackInApp } from '../../lib/navigation';
import {
  ArrowLeft,
  Ban,
  Camera,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  IndianRupee,
  MapPin,
  Package,
  Pencil,
  RefreshCw,
  Save,
  ShoppingCart,
  Star,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Printer,
  Share2,
  X,
  AlertTriangle,
} from 'lucide-react';
import {
  downloadCatalogProductImage,
  fetchCatalog,
  fetchCatalogProductDetail,
  fetchCatalogSpareLinks,
  assignProductCategory,
  expectsCatalogPackageInfo,
  formatCurrencyWhole,
  formatProductTitle,
  formatStockQuantity,
  getFinishedGoodsForSpareMapping,
  getSparesForSpareMapping,
  hasCatalogCategory,
  isCatalogSparePartProduct,
  mergeCatalogProductLedgerStock,
  saveCatalogProductSpareLinks,
  saveCatalogSpareProductLinks,
  setCatalogProductHidden,
  setCatalogProductMerchFlag,
  setCatalogProductRestrictedSalesStates,
  setCatalogProductStatus,
  updateCatalogProductDetails,
  updateCatalogProductOverlays,
  uploadCatalogProductImage,
  deleteCatalogProductImage,
} from '../../lib/catalog';
import {
  loadApprovalNumberOptions,
  loadGatcStampingPrices,
  loadModelNumbers,
  loadMrpRules,
  loadSpareGroups,
  type CatalogGatcStampingPriceEntry,
  type CatalogSpareGroupOption,
} from '../../lib/catalogProductSettings';
import {
  calculateProductMrpInclGst,
  resolveMrpGroupRule,
} from '../../lib/catalogMrp';
import type { CatalogApprovalNumberOption } from '../../constants/catalogProductSettings';
import { getCategoryTheme } from '../../lib/category-display';
import { useCart } from '../../context/useCart';
import { useCartFly } from '../../context/useCartFly';
import { useConfirm } from '../../context/ConfirmContext';
import { useDealerOrderStockGate } from '../../hooks/useDealerOrderStockGate';
import { useDealerPriceLevels, useDealerUnitPrice } from '../../hooks/useDealerUnitPrice';
import { isCatalogProductSalesRestricted } from '../../lib/catalogSalesRestriction';
import {
  DEALER_ORDER_SCHEDULED_MESSAGE,
  DEALER_ORDER_SCHEDULED_TITLE,
  DEALER_ORDER_UNAVAILABLE_MESSAGE,
} from '../../lib/dealerOrderStock';
import { useDealerCatalogMrp } from '../../lib/dealerCatalogMrp';
import {
  canSeeDealerUnitPrice,
  dealerStaffTeam,
  isDealerAdminStaff,
  isLimitedDealerStaff,
} from '../../lib/dealerAccess';
import { CatalogMrpLabel, DealerPriceDisplay } from './DealerPriceDisplay';
import { DealerMrpEditButton } from './DealerMrpEditButton';
import { CatalogMerchBadges } from './CatalogMerchBadges';
import { ProductSalesRestrictionSheet } from './ProductSalesRestrictionSheet';
import { RestrictedItemBadge, RestrictedItemWhyBox } from './RestrictedItemBadge';
import { listItemsByCatalogProduct } from '../../lib/yesStore/data';
import {
  calculateGroupTotals,
  formatQtyDifference,
  type InventoryAuditGroupTotals,
} from '../../lib/yesStore/inventoryAudit';
import type { CatalogProduct, CatalogProductDetail, CatalogCategory } from '../../types/catalog';
import { DecimalTextInput } from '../DecimalAmountInput';
import { useAuth } from '../../context/AuthContext';
import { canSuperAdminWrite } from '../../lib/staffAccess';
import { getCatalogSiteInventory } from '../../lib/catalogSiteInventory/data';
import {
  CATALOG_INVENTORY_SITE_CONFIG,
  resolveActiveInventorySites,
} from '../../lib/catalogInventorySites';
import { ProductDetailTabs, DEALER_PRODUCT_DETAIL_TABS, type ProductDetailTabId } from './ProductDetailTabs';
import { ProductPackageInfo } from './ProductPackageInfo';
import type { ProductNcExistingLocation } from './ProductNcPanel';
import { ProductOpenNcTile } from './ProductOpenNcTile';
import { ProductSiteStockLocations } from './ProductSiteStockLocations';
import { ProductSpareIndentBlock } from './ProductSpareIndentBlock';
import { listOpenAuditCycles } from '../../lib/auditCycles/data';
import {
  catalogGridStockQty,
  catalogGridStockUsesLedger,
  resolveAdjustedAuditDisplay,
} from '../../lib/catalogProductAudit/display';
import { refreshHeadOfficeAuditSnapshot } from '../../lib/catalogProductAudit/data';
import { getCatalogProductNc } from '../../lib/catalogNc/data';
import type { AuditCycleDoc } from '../../types/audit-cycle';
import { auditCycleSiteLabel } from '../../types/audit-cycle';
import {
  catalogSiteInventoryTotalQuantity,
  getCatalogSiteInventoryLocations,
  type CatalogSiteInventoryDoc,
} from '../../types/catalog-site-inventory';
import type { CatalogNcDoc } from '../../types/catalog-nc';
import { formatNcLocationLabel, ncLocationKey } from '../../types/catalog-nc';
import type { YesStoreItemDoc } from '../../types/yes-store';
import {
  buildProductNavState,
  buildSpareNavState,
  isSparePartsListOrigin,
  normalizeCatalogOrigin,
  type CatalogNavState,
} from '../../lib/catalogNav';
import {
  BinLabelPrintDialog,
  productPackLabelFieldsFromCatalog,
} from './BinLabelPrintDialog';
import type { BinLabelFields } from '../../lib/localPrinterLabel';
import { ProductWhatsAppShareDialog } from './ProductWhatsAppShareDialog';
import { CatalogVideoPlayer } from './CatalogVideoCover';
import { getCatalogProductGallery } from '../../lib/catalogMedia/data';
import {
  findCatalogBrochureImage,
  shareCatalogMediaFile,
} from '../../lib/catalogMedia/share';
import type { CatalogMediaFile } from '../../types/catalog-media';
import { CategoryThumbnail } from './CategoryThumbnail';
import { SpareLinkEditor } from './SpareLinkEditor';
import { StockBadge, StockQuantity } from './StockBadge';
import { StampingShieldIcon } from './StampingShieldIcon';
import { useCatalogPageHeader } from '../../context/PageHeaderContext';

function themeIndexFromId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash + id.charCodeAt(i) * (i + 1)) % 9973;
  }
  return hash;
}

function normalizeGatcIdList(ids: string[] | null | undefined): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.map(id => String(id ?? '').trim()).filter(Boolean))];
}

function sameGatcIdList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((id, i) => id === right[i]);
}

function formatGatcOptionLabel(entry: CatalogGatcStampingPriceEntry): string {
  const price = entry.price.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${entry.stampingRange} · ₹${price}`;
}

export const ProductDetailView: React.FC<{
  productId: string;
  backPath: string;
  backLabel?: string;
  backState?: CatalogNavState | null;
  preview?: CatalogProduct | null;
  variant?: 'app' | 'public';
  isSpareDetail?: boolean;
  showWarehouseStock?: boolean;
  showStockQuantity?: boolean;
  showAuditedStock?: boolean;
  showCartActions?: boolean;
  isCartable?: (product: CatalogProduct) => boolean;
  ordersPath?: string;
  showRelatedLinks?: boolean;
  manageSpareLinks?: boolean;
  canEditProductDetails?: boolean;
  canEditProductImages?: boolean;
  canSetInactive?: boolean;
  onInactiveSuccess?: () => void;
  productsBasePath?: string;
  sparesBasePath?: string;
  currentNavState?: CatalogNavState | null;
  visibleTabs?: readonly ProductDetailTabId[];
  canWriteMedia?: boolean;
  mediaActorUid?: string;
  mediaActorName?: string | null;
}> = ({
  productId,
  backPath,
  backLabel = 'Back to products',
  backState = null,
  preview = null,
  variant = 'app',
  isSpareDetail = false,
  showWarehouseStock = false,
  showStockQuantity = false,
  showAuditedStock = false,
  showCartActions = false,
  isCartable,
  ordersPath = '/dealer/orders',
  showRelatedLinks = false,
  manageSpareLinks = false,
  canEditProductDetails = false,
  canEditProductImages,
  canSetInactive = false,
  onInactiveSuccess,
  productsBasePath = '/dealer/products',
  sparesBasePath = '/dealer/products/spare',
  currentNavState = null,
  visibleTabs,
  canWriteMedia = false,
  mediaActorUid = '',
  mediaActorName = null,
}) => {
  const editImages = canEditProductImages ?? canEditProductDetails;
  const canEnterProductEdit = editImages || canEditProductDetails;
  const navigate = useNavigate();
  const { user } = useAuth();
  const isDealerPortal = user?.role === 'dealer' || user?.role === 'dealer_staff';
  const goBack = useCallback(() => {
    const origin = normalizeCatalogOrigin(currentNavState);
    // Spare list/rack/QR: restore explicit context instead of blind history back.
    if (isSparePartsListOrigin(origin) || origin === 'unlinked') {
      if (backState) navigate(backPath, { state: backState });
      else navigate(backPath);
      return;
    }
    if (canNavigateBackInApp()) {
      navigate(-1);
      return;
    }
    if (backState) navigate(backPath, { state: backState });
    else navigate(backPath);
  }, [backPath, backState, navigate, currentNavState]);
  const { addItem, getQuantity } = useCart();
  const { flyToCart } = useCartFly();
  const dealerStock = useDealerOrderStockGate();
  const { billingState } = useDealerPriceLevels();
  const confirm = useConfirm();
  const [quantityText, setQuantityText] = useState('1');
  const [addedFlash, setAddedFlash] = useState(false);
  const [product, setProduct] = useState<CatalogProductDetail | CatalogProduct | null>(preview);
  const dealerPricing = useDealerUnitPrice(isDealerPortal ? product : null);
  const dealerMrpState = useDealerCatalogMrp(isDealerPortal ? product?.id : null);
  const catalogMrp = product?.mrpOverride != null && Number(product.mrpOverride) > 0
    ? Math.round(Number(product.mrpOverride) * 100) / 100
    : null;
  const displayedMrp = dealerMrpState.mrp ?? catalogMrp;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [relatedItems, setRelatedItems] = useState<CatalogProduct[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedKind, setRelatedKind] = useState<'spares' | 'products'>('spares');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorPool, setEditorPool] = useState<CatalogProduct[]>([]);
  const [editorSaving, setEditorSaving] = useState(false);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageDeleting, setImageDeleting] = useState(false);
  const [imageDownloading, setImageDownloading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [hiddenUpdating, setHiddenUpdating] = useState(false);
  const [merchUpdating, setMerchUpdating] = useState<'newArrival' | 'discontinuedSoon' | null>(null);
  const [restrictionUpdating, setRestrictionUpdating] = useState(false);
  const [restrictionSheetOpen, setRestrictionSheetOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [productEditMode, setProductEditMode] = useState(false);
  const [editName, setEditName] = useState('');
  const [editSku, setEditSku] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editMrpOverride, setEditMrpOverride] = useState('');
  const [applyingMrpEquation, setApplyingMrpEquation] = useState(false);
  const [editModelNumber, setEditModelNumber] = useState('');
  const [editApprovalNumber, setEditApprovalNumber] = useState('');
  const [editSpareGroupId, setEditSpareGroupId] = useState('');
  const [editGatcIds, setEditGatcIds] = useState<string[]>([]);
  const [editPas, setEditPas] = useState(false);
  const [editPasModelId, setEditPasModelId] = useState('');
  const [modelNumberOptions, setModelNumberOptions] = useState<string[]>([]);
  const [approvalNumberOptions, setApprovalNumberOptions] = useState<CatalogApprovalNumberOption[]>([]);
  const [spareGroupOptions, setSpareGroupOptions] = useState<CatalogSpareGroupOption[]>([]);
  const [gatcOptions, setGatcOptions] = useState<CatalogGatcStampingPriceEntry[]>([]);
  const [optionListsLoading, setOptionListsLoading] = useState(false);
  const [editCategoryId, setEditCategoryId] = useState('');
  const [categoryOptions, setCategoryOptions] = useState<CatalogCategory[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<CatalogCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [auditItems, setAuditItems] = useState<YesStoreItemDoc[]>([]);
  const [openAuditCycles, setOpenAuditCycles] = useState<AuditCycleDoc[] | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [cochinRecord, setCochinRecord] = useState<CatalogSiteInventoryDoc | null>(null);
  const [headOfficeRecord, setHeadOfficeRecord] = useState<CatalogSiteInventoryDoc | null>(null);
  const [ncDoc, setNcDoc] = useState<CatalogNcDoc | null>(null);
  const [detailTab, setDetailTab] = useState<ProductDetailTabId | undefined>(undefined);
  const [ncFocusLineId, setNcFocusLineId] = useState<string | null>(null);
  const [activeGalleryIndex, setActiveGalleryIndex] = useState(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const addImageInputRef = useRef<HTMLInputElement>(null);
  const captureInputRef = useRef<HTMLInputElement>(null);
  const carouselRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [titleInView, setTitleInView] = useState(true);
  const [printLabelFields, setPrintLabelFields] = useState<BinLabelFields | null>(null);
  const [whatsappShareOpen, setWhatsappShareOpen] = useState(false);
  const [mediaFiles, setMediaFiles] = useState<CatalogMediaFile[]>([]);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [brochurePreviewOpen, setBrochurePreviewOpen] = useState(false);
  const [sharingMedia, setSharingMedia] = useState(false);
  const [auditRefreshBusy, setAuditRefreshBusy] = useState(false);
  const [auditRefreshError, setAuditRefreshError] = useState<string | null>(null);
  const scrolledHeaderTitle = useMemo(() => {
    if (variant !== 'app' || titleInView || !product) return null;
    return formatProductTitle(productEditMode ? editName || product.name : product.name);
  }, [variant, titleInView, product, productEditMode, editName]);

  useCatalogPageHeader({
    title: scrolledHeaderTitle,
    showBack: variant === 'app',
    onBack: goBack,
  }, variant === 'app');

  useEffect(() => {
    if (variant !== 'app') return undefined;
    const node = titleRef.current;
    if (!node) return undefined;

    const headerHeight = getComputedStyle(document.documentElement)
      .getPropertyValue('--header-height')
      .trim() || '72px';
    const observer = new IntersectionObserver(
      ([entry]) => setTitleInView(entry.isIntersecting),
      { root: null, rootMargin: `-${headerHeight} 0px 0px 0px`, threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [variant, product?.id, productEditMode]);

  useEffect(() => {
    setTitleInView(true);
  }, [product?.id]);

  const theme = useMemo(
    () => getCategoryTheme(themeIndexFromId(productId)),
    [productId],
  );

  const cardStyle = {
    '--cat-accent': theme.accent,
    '--cat-badge': theme.badge,
  } as React.CSSProperties;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    void fetchCatalogProductDetail(productId)
      .then(detail => {
        if (!active) return;
        if (!detail.imageUrl && preview?.imageUrl) {
          detail.imageUrl = preview.imageUrl;
        }
        const merged = mergeCatalogProductLedgerStock(detail, preview);
        // Server omitted auditSnapshot (deleted) — do not keep a stale preview snapshot.
        if (!merged.auditSnapshot) {
          const { auditSnapshot: _removed, ...rest } = merged as CatalogProductDetail & {
            auditSnapshot?: CatalogProduct['auditSnapshot'];
          };
          setProduct(rest);
          return;
        }
        setProduct(merged);
      })
      .catch(err => {
        if (!active) return;
        if (preview) {
          setProduct(preview);
        } else {
          setError(err instanceof Error ? err.message : 'Could not load product.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [productId, preview]);

  useEffect(() => {
    let active = true;
    void fetchCatalog()
      .then(data => {
        if (active) setCatalogCategories(data.categories ?? []);
      })
      .catch(() => {
        if (active) setCatalogCategories([]);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const spareClassificationCategories = useMemo((): CatalogCategory[] => {
    if (categoryOptions.length > 0) return categoryOptions;
    if (catalogCategories.length > 0) return catalogCategories;
    if (!product?.categoryId) return [];
    return [{
      id: product.categoryId,
      name: product.categoryName ?? '',
      productCount: 0,
      displayOrder: 0,
      thumbnailUrl: null,
    }];
  }, [categoryOptions, catalogCategories, product?.categoryId, product?.categoryName]);

  const isSpareItem = product
    ? isCatalogSparePartProduct(product, spareClassificationCategories)
    : false;
  const staffTeam = dealerStaffTeam(user);
  const showDealerChargePrice = !isDealerPortal
    || canSeeDealerUnitPrice(user, isSpareItem);
  const canEditDealerMrp = user?.role === 'dealer' || isDealerAdminStaff(user);
  const ownerSpareUsesMrpAsList = (user?.role === 'dealer' || isDealerAdminStaff(user))
    && isSpareItem
    && dealerMrpState.mrp != null;
  /** Directors (owner) may see finished-goods qty; Sales/Service staff never. */
  const hideDealerSpareQty = isDealerPortal && isSpareItem;
  const hideTeamQty = isLimitedDealerStaff(user);
  const showDetailQty = showStockQuantity && !hideDealerSpareQty && !hideTeamQty;
  const expectsPackageInfo = Boolean(
    product && expectsCatalogPackageInfo(product, spareClassificationCategories),
  );
  const isCategorizedProduct = Boolean(
    product && hasCatalogCategory(product) && !isSpareItem,
  );

  const approvalDocument = useMemo(() => {
    if (!isCategorizedProduct || !product?.approvalNumber) return null;
    const selected = approvalNumberOptions.find(
      opt => opt.value === product.approvalNumber,
    );
    if (!selected?.pdfUrl) return null;
    return {
      approvalNumber: product.approvalNumber,
      pdfUrl: selected.pdfUrl,
      pdfFileName: selected.pdfFileName ?? null,
    };
  }, [isCategorizedProduct, product?.approvalNumber, approvalNumberOptions]);

  const stampingChipLines = useMemo(() => {
    if (!isCategorizedProduct || !product) return [];
    return normalizeGatcIdList(product.gatcStampingPriceIds).map(id => {
      const opt = gatcOptions.find(entry => entry.id === id);
      return {
        id,
        label: opt ? formatGatcOptionLabel(opt) : id,
      };
    });
  }, [isCategorizedProduct, product, gatcOptions]);

  useEffect(() => {
    if (!isSpareItem) {
      setSpareGroupOptions([]);
      return;
    }
    let active = true;
    void loadSpareGroups()
      .then(groups => {
        if (active) setSpareGroupOptions(groups);
      })
      .catch(() => {
        if (active) setSpareGroupOptions([]);
      });
    return () => {
      active = false;
    };
  }, [isSpareItem, productId]);

  useEffect(() => {
    if (!isCategorizedProduct) {
      setApprovalNumberOptions([]);
      setGatcOptions([]);
      return;
    }
    let active = true;
    void Promise.all([loadApprovalNumberOptions(), loadGatcStampingPrices()])
      .then(([approvals, gatc]) => {
        if (!active) return;
        setApprovalNumberOptions(approvals);
        setGatcOptions(gatc);
      })
      .catch(() => {
        if (!active) return;
        setApprovalNumberOptions([]);
        setGatcOptions([]);
      });
    return () => {
      active = false;
    };
  }, [isCategorizedProduct, productId]);

  useEffect(() => {
    if (!showAuditedStock || !productId) {
      setAuditItems([]);
      return;
    }

    let active = true;
    setAuditLoading(true);
    void listItemsByCatalogProduct(productId)
      .then(items => {
        if (active) setAuditItems(items);
      })
      .catch(() => {
        if (active) setAuditItems([]);
      })
      .finally(() => {
        if (active) setAuditLoading(false);
      });

    return () => {
      active = false;
    };
  }, [showAuditedStock, productId]);

  useEffect(() => {
    if (!showAuditedStock || !productId) {
      setCochinRecord(null);
      setHeadOfficeRecord(null);
      return;
    }

    let active = true;
    void Promise.all([
      getCatalogSiteInventory(productId, 'cochin'),
      getCatalogSiteInventory(productId, 'head_office'),
    ])
      .then(([cochin, headOffice]) => {
        if (!active) return;
        setCochinRecord(cochin);
        setHeadOfficeRecord(headOffice);
      })
      .catch(() => {
        if (!active) return;
        setCochinRecord(null);
        setHeadOfficeRecord(null);
      });

    return () => {
      active = false;
    };
  }, [showAuditedStock, productId]);

  useEffect(() => {
    if (!showAuditedStock || !productId) {
      setNcDoc(null);
      return;
    }
    let active = true;
    void getCatalogProductNc(productId)
      .then(data => {
        if (active) setNcDoc(data);
      })
      .catch(() => {
        if (active) setNcDoc(null);
      });
    return () => {
      active = false;
    };
  }, [showAuditedStock, productId]);

  useEffect(() => {
    if (!showAuditedStock) {
      setOpenAuditCycles(null);
      return;
    }
    let active = true;
    void listOpenAuditCycles()
      .then(cycles => {
        if (active) setOpenAuditCycles(cycles);
      })
      .catch(() => {
        if (active) setOpenAuditCycles([]);
      });
    return () => {
      active = false;
    };
  }, [showAuditedStock]);

  const activeInventorySites = useMemo(() => {
    if (!product || !showAuditedStock) return [];
    return resolveActiveInventorySites({
      product,
      auditItems,
      cochinRecord,
      headOfficeRecord,
      preferredSite: isSpareItem ? 'head_office' : 'cochin',
    });
  }, [product, showAuditedStock, auditItems, cochinRecord, headOfficeRecord, isSpareItem]);

  const canEditCochin = showAuditedStock && (
    user?.role === 'staff' || canSuperAdminWrite(user)
  );
  const canEditHeadOffice = canEditCochin;

  const catalogImageUrls = useMemo(() => {
    const fromUrls = (product?.imageUrls?.length
      ? product.imageUrls
      : []
    ).filter((url): url is string => Boolean(url?.trim()));
    if (fromUrls.length) {
      // Keep gallery docs even if imageUrls is stale/short.
      const docs = product?.imageDocs ?? [];
      if (!docs.length) return fromUrls;
      const merged = [...fromUrls];
      const pathKey = (url: string) => url.split('?')[0] ?? url;
      const seen = new Set(merged.map(pathKey));
      for (const doc of docs) {
        const url = doc.url?.trim();
        if (!url) continue;
        const key = pathKey(url);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(url);
      }
      return merged;
    }
    const primary = product?.imageUrl?.trim();
    if (primary) {
      const gallery = (product?.imageDocs ?? [])
        .map(doc => doc.url?.trim())
        .filter((url): url is string => Boolean(url) && url !== primary);
      return [primary, ...gallery];
    }
    return (product?.imageDocs ?? [])
      .map(doc => doc.url?.trim())
      .filter((url): url is string => Boolean(url));
  }, [product?.imageUrl, product?.imageUrls, product?.imageDocs]);

  // Catalog carousel is catalog-only — warehouse bin photos sync to Zoho/catalog on link.
  const galleryUrls = catalogImageUrls;
  const productImageCount = catalogImageUrls.length;
  const mediaVideos = useMemo(
    () => mediaFiles.filter(file => file.kind === 'video' && file.url.trim()),
    [mediaFiles],
  );
  const brochureFile = useMemo(() => findCatalogBrochureImage(mediaFiles), [mediaFiles]);
  const gallerySlides = useMemo(() => {
    const photos = catalogImageUrls.map(url => ({ type: 'image' as const, url }));
    const videos = mediaVideos.map(file => ({ type: 'video' as const, file }));
    return [...photos, ...videos];
  }, [catalogImageUrls, mediaVideos]);

  useEffect(() => {
    const id = product?.id;
    if (!id) {
      setMediaFiles([]);
      return;
    }
    let cancelled = false;
    void getCatalogProductGallery('media', id)
      .then(doc => {
        if (!cancelled) setMediaFiles(doc?.files ?? []);
      })
      .catch(() => {
        if (!cancelled) setMediaFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [product?.id]);

  // Reset carousel only when switching products — not after every upload/add.
  useEffect(() => {
    setActiveGalleryIndex(0);
    setPlayingVideoId(null);
    setBrochurePreviewOpen(false);
    if (carouselRef.current) carouselRef.current.scrollLeft = 0;
  }, [product?.id]);

  useEffect(() => {
    setActiveGalleryIndex(index => {
      if (gallerySlides.length === 0) return 0;
      return Math.min(index, gallerySlides.length - 1);
    });
  }, [gallerySlides.length]);

  useEffect(() => {
    const slide = gallerySlides[activeGalleryIndex];
    if (slide?.type !== 'video') setPlayingVideoId(null);
  }, [activeGalleryIndex, gallerySlides]);

  useEffect(() => {
    if (!brochurePreviewOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [brochurePreviewOpen]);

  const auditTotals = useMemo<InventoryAuditGroupTotals | null>(() => {
    if (!showAuditedStock || !product || auditItems.length === 0) return null;
    return calculateGroupTotals(auditItems, product);
  }, [showAuditedStock, product, auditItems]);

  const livePhysicalQty = useMemo(() => {
    if (!showAuditedStock || !product) return null;
    let total = 0;
    let hasAny = false;
    if (activeInventorySites.includes('head_office')) {
      if (auditTotals) {
        total += auditTotals.countedQty;
        hasAny = true;
      } else if (headOfficeRecord) {
        total += catalogSiteInventoryTotalQuantity(headOfficeRecord);
        hasAny = true;
      }
    }
    if (activeInventorySites.includes('cochin') && cochinRecord) {
      total += catalogSiteInventoryTotalQuantity(cochinRecord);
      hasAny = true;
    }
    if (hasAny) return total;
    return auditTotals?.countedQty ?? null;
  }, [
    showAuditedStock,
    product,
    activeInventorySites,
    auditTotals,
    cochinRecord,
    headOfficeRecord,
  ]);

  const adjustedAudit = useMemo(
    () => resolveAdjustedAuditDisplay({
      currentZohoQty: product?.stock ?? null,
      snapshot: product?.auditSnapshot ?? null,
      livePhysicalQty,
    }),
    [product?.stock, product?.auditSnapshot, livePhysicalQty],
  );

  /** Top-left qty pill: audited stock, or ledger in/out closing for Software Keys. */
  const detailGridStockQty = useMemo(
    () => (product && showDetailQty ? catalogGridStockQty(product) : 0),
    [product, showDetailQty],
  );

  const detailGridStockStatus = useMemo(() => {
    if (detailGridStockQty <= 0) return 'out_of_stock' as const;
    if (product?.stockStatus === 'low_stock') return 'low_stock' as const;
    return 'in_stock' as const;
  }, [detailGridStockQty, product?.stockStatus]);

  const detailGridStockTitle = useMemo(() => {
    if (!product) return '';
    const qtyLabel = formatStockQuantity(detailGridStockQty, product.unit);
    if (catalogGridStockUsesLedger(product)) {
      return `In/out stock: ${qtyLabel}`;
    }
    return `Audited stock: ${qtyLabel}`;
  }, [product, detailGridStockQty]);

  const summaryAuditedQty = showAuditedStock ? adjustedAudit.displayAuditedQty : null;
  const summaryDifference = showAuditedStock ? adjustedAudit.displayDifference : null;

  const detailOpenCycles = useMemo(
    () => (openAuditCycles ?? []).filter(cycle => activeInventorySites.includes(cycle.site)),
    [openAuditCycles, activeInventorySites],
  );

  const zohoMovedDuringOpenCycle = useMemo(() => {
    if (!product?.auditSnapshot || detailOpenCycles.length === 0) return false;
    const zohoAtAudit = Number(product.auditSnapshot.zohoQtyAtAudit);
    return Number.isFinite(zohoAtAudit) && product.stock !== zohoAtAudit;
  }, [product?.auditSnapshot, product?.stock, detailOpenCycles.length]);

  const auditedStockLabel = useMemo(() => {
    if (summaryAuditedQty == null) return null;
    if (
      adjustedAudit.hasAuditSnapshot
      && auditTotals?.mode === 'bundle'
      && activeInventorySites.length === 1
      && activeInventorySites[0] === 'head_office'
    ) {
      const physicalAtAudit = adjustedAudit.physicalQtyAtAudit ?? summaryAuditedQty;
      return `${physicalAtAudit} complete (${auditTotals.rawCountedQty} parts)`;
    }
    return formatStockQuantity(summaryAuditedQty, product?.unit ?? 'pcs');
  }, [
    summaryAuditedQty,
    adjustedAudit.hasAuditSnapshot,
    adjustedAudit.physicalQtyAtAudit,
    auditTotals,
    activeInventorySites,
    product?.unit,
  ]);

  const auditedLiveMismatch = useMemo(() => {
    if (!showAuditedStock || detailOpenCycles.length === 0) return false;
    if (livePhysicalQty == null || !product?.auditSnapshot) return false;
    // Compare live bins to last physical site totals (not Zoho-adjusted Audited).
    const snap = product.auditSnapshot;
    const warehouseFrozen =
      Number(snap.headOfficeQtyAtAudit ?? 0) + Number(snap.cochinQtyAtAudit ?? 0);
    if (livePhysicalQty !== warehouseFrozen) return true;
    // GRN posted to Zoho without pending inbound can leave Audited negative while bins hold stock.
    return summaryAuditedQty != null && summaryAuditedQty < 0 && livePhysicalQty > 0;
  }, [
    showAuditedStock,
    detailOpenCycles.length,
    livePhysicalQty,
    product?.auditSnapshot,
    summaryAuditedQty,
  ]);

  const handleRefreshAuditedFromLocations = useCallback(async () => {
    if (!product || auditRefreshBusy) return;
    setAuditRefreshBusy(true);
    setAuditRefreshError(null);
    try {
      const result = await refreshHeadOfficeAuditSnapshot(product.id);
      if (!result) {
        setAuditRefreshError('No open Head Office audit cycle — counting is locked.');
        return;
      }
      const detail = await fetchCatalogProductDetail(product.id);
      setProduct(detail);
      const items = await listItemsByCatalogProduct(product.id);
      setAuditItems(items);
    } catch (err) {
      setAuditRefreshError(
        err instanceof Error ? err.message : 'Could not refresh audited stock.',
      );
    } finally {
      setAuditRefreshBusy(false);
    }
  }, [product, auditRefreshBusy]);

  const scrollToNcSection = useCallback((lineId?: string | null) => {
    setNcFocusLineId(lineId ?? null);
    setDetailTab('nc');
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        document.getElementById('product-detail-tab-panel-nc')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 50);
    });
  }, []);

  const handleDetailTabChange = useCallback((tab: ProductDetailTabId) => {
    if (tab !== 'nc') setNcFocusLineId(null);
    setDetailTab(tab);
  }, []);

  const summaryNcQty = showAuditedStock ? (ncDoc?.openNcQty ?? 0) : null;

  const ncExistingLocations = useMemo((): ProductNcExistingLocation[] => {
    const locations: ProductNcExistingLocation[] = [];
    for (const row of getCatalogSiteInventoryLocations(cochinRecord)) {
      const location = {
        site: 'cochin' as const,
        zoneId: row.zoneId.trim().toLowerCase(),
        zoneRowNumber: row.zoneRowNumber,
      };
      locations.push({
        key: ncLocationKey(location),
        site: 'cochin',
        label: formatNcLocationLabel(location),
        auditedQty: row.quantity,
        location,
      });
    }
    const headOffice = new Map<string, ProductNcExistingLocation>();
    for (const item of auditItems) {
      const location = {
        site: 'head_office' as const,
        rackId: item.rackId.trim().toLowerCase(),
        rowNumber: item.rowNumber,
        binNumber: item.binNumber,
      };
      const key = ncLocationKey(location);
      const existing = headOffice.get(key);
      if (existing) {
        existing.auditedQty += item.quantity ?? 0;
      } else {
        headOffice.set(key, {
          key,
          site: 'head_office',
          label: formatNcLocationLabel(location),
          auditedQty: item.quantity ?? 0,
          location,
        });
      }
    }
    locations.push(...headOffice.values());
    return locations;
  }, [cochinRecord, auditItems]);

  const summaryColumns = useMemo(() => {
    const cols: Array<{
      key: string;
      label: string;
      shortLabel: string;
      tone: 'zoho' | 'audited' | 'diff' | 'nc';
      diffState?: 'over' | 'under' | 'match';
    }> = [];

    if (showStockQuantity && !isDealerPortal) {
      cols.push({ key: 'zoho', label: 'Zoho stock', shortLabel: 'Zoho', tone: 'zoho' });
    }
    if (showAuditedStock) {
      cols.push({ key: 'audited', label: 'Audited stock', shortLabel: 'Audited', tone: 'audited' });
    }
    if (showAuditedStock && summaryDifference != null) {
      const difference = summaryDifference;
      cols.push({
        key: 'diff',
        label: 'Difference',
        shortLabel: 'Diff',
        tone: 'diff',
        diffState: difference > 0 ? 'over' : difference < 0 ? 'under' : 'match',
      });
    }
    if ((showStockQuantity || showAuditedStock) && !isDealerPortal) {
      cols.push({ key: 'nc', label: 'NC', shortLabel: 'NC', tone: 'nc' });
    }
    return cols;
  }, [showStockQuantity, showAuditedStock, summaryDifference, isDealerPortal]);

  const renderStockValue = (key: string) => {
    if (!product) return null;
    switch (key) {
      case 'zoho':
        return formatStockQuantity(product.stock, product.unit);
      case 'audited':
        return auditLoading ? '…' : auditedStockLabel ?? '—';
      case 'diff':
        return summaryDifference != null
          ? formatQtyDifference(summaryDifference)
          : '—';
      case 'nc':
        return summaryNcQty == null ? '0' : String(summaryNcQty);
      default:
        return null;
    }
  };


  const showLinksSection = showRelatedLinks || manageSpareLinks;

  const loadRelatedLinks = useCallback(async () => {
    if (!product || !showLinksSection) return;
    setRelatedLoading(true);
    setLinkError(null);
    try {
      const response = isCategorizedProduct
        ? await fetchCatalogSpareLinks({ productId: product.id })
        : await fetchCatalogSpareLinks({ spareId: product.id });
      setRelatedKind(response.kind);
      setRelatedItems(response.items);
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not load related items.');
      setRelatedItems([]);
    } finally {
      setRelatedLoading(false);
    }
  }, [product, showLinksSection, isCategorizedProduct]);

  useEffect(() => {
    void loadRelatedLinks();
  }, [loadRelatedLinks]);

  const openLinkEditor = async () => {
    if (!product) return;
    setLinkError(null);
    try {
      const catalog = await fetchCatalog();
      const categories = catalog.categories ?? [];
      const pool = isCategorizedProduct
        ? getSparesForSpareMapping(catalog.items, categories)
        : getFinishedGoodsForSpareMapping(catalog.items, categories);
      setEditorPool(pool);
      setEditorOpen(true);
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not load products for mapping.');
    }
  };

  const handleSaveLinks = async (ids: string[]) => {
    if (!product) return;
    setEditorSaving(true);
    setLinkError(null);
    try {
      if (isCategorizedProduct) {
        await saveCatalogProductSpareLinks(product.id, ids);
      } else {
        await saveCatalogSpareProductLinks(product.id, ids);
      }
      setEditorOpen(false);
      await loadRelatedLinks();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not save mapping.');
    } finally {
      setEditorSaving(false);
    }
  };

  const handleUnlinkRelated = async (item: CatalogProduct) => {
    if (!product || !manageSpareLinks || unlinkingId) return;
    const ok = await confirm({
      title: relatedKind === 'spares' ? 'Unlink spare?' : 'Unlink product?',
      message:
        relatedKind === 'spares'
          ? `Remove “${item.name}” from this product’s spare map? This updates Firebase on both sides.`
          : `Remove “${item.name}” from this spare’s product map? This updates Firebase on both sides.`,
      confirmLabel: 'Unlink',
      destructive: true,
    });
    if (!ok) return;

    const nextIds = relatedItems.map(related => related.id).filter(id => id !== item.id);
    setUnlinkingId(item.id);
    setLinkError(null);
    try {
      if (isCategorizedProduct) {
        await saveCatalogProductSpareLinks(product.id, nextIds);
      } else {
        await saveCatalogSpareProductLinks(product.id, nextIds);
      }
      await loadRelatedLinks();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not unlink item.');
    } finally {
      setUnlinkingId(null);
    }
  };

  const relatedLinkState = useCallback((item: CatalogProduct): CatalogNavState => {
    if (!product) {
      return { preview: item };
    }
    if (relatedKind === 'spares') {
      return buildSpareNavState(item, {
        origin: 'product',
        parentProduct: product,
        returnCategoryId: product.categoryId ?? undefined,
      });
    }
    return buildProductNavState(item, {
      origin: 'spare',
      parentSpare: product,
      parentSpareNav: currentNavState ?? undefined,
    });
  }, [product, relatedKind, currentNavState]);

  const detail = product as CatalogProductDetail | null;
  const warehousesWithStock = useMemo(
    () => detail?.warehouses?.filter(w => w.warehouseName && w.stock > 0) ?? [],
    [detail?.warehouses],
  );
  const cartQty = product ? getQuantity(product.id) : 0;
  const salesRestricted = isDealerPortal && isCatalogProductSalesRestricted(product, billingState);
  const dealerCanAdd = dealerStock.canOrder(product) && !salesRestricted;
  const dealerInboundOnly = dealerStock.usesScheduledInbound(product);
  const dealerInboundQty = product ? dealerStock.scheduledQty(product.id) : 0;

  const parseQuantity = useCallback((value: string) => Math.max(1, parseInt(value, 10) || 1), []);

  const bumpQuantity = useCallback((delta: number) => {
    setQuantityText(current => String(Math.max(1, parseQuantity(current) + delta)));
  }, [parseQuantity]);

  const commitQuantityText = useCallback(() => {
    setQuantityText(current => String(parseQuantity(current)));
  }, [parseQuantity]);

  useEffect(() => {
    setQuantityText('1');
  }, [productId]);

  const handleAddToCart = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!product || !dealerCanAdd) return;
    const quantity = parseQuantity(quantityText);
    setQuantityText(String(quantity));
    // Stampable items add without stamping; dealer configures in cart.
    if (addItem(product, quantity)) {
      flyToCart(event.currentTarget, { imageUrl: product.imageUrl });
      setAddedFlash(true);
      window.setTimeout(() => setAddedFlash(false), 1500);
    }
  };

  const applyImageResult = useCallback((
    result: { imageUrl: string | null; imageUrls: string[]; imageDocs?: CatalogProduct['imageDocs'] },
    focusIndex: number,
  ) => {
    const syncedAt = new Date().toISOString();
    setProduct(prev => (prev ? {
      ...prev,
      imageUrl: result.imageUrl,
      imageUrls: result.imageUrls,
      imageDocs: result.imageDocs,
      syncedAt,
    } : prev));
    const nextIndex = Math.max(0, Math.min(focusIndex, Math.max(0, result.imageUrls.length - 1)));
    setActiveGalleryIndex(nextIndex);
    window.requestAnimationFrame(() => {
      const track = carouselRef.current;
      if (!track) return;
      track.scrollTo({ left: nextIndex * track.clientWidth, behavior: 'auto' });
    });
  }, []);

  const handleImagePick = async (
    event: React.ChangeEvent<HTMLInputElement>,
    mode: 'replace' | 'add' = 'replace',
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !product || !productEditMode || !editImages) return;

    setImageUploading(true);
    setImageError(null);
    setImageNotice(null);
    try {
      if (mode === 'add') {
        const result = await uploadCatalogProductImage(product.id, file, 'add');
        applyImageResult(result, Math.max(0, result.imageUrls.length - 1));
        return;
      }

      // Replace the photo currently on screen (main or gallery slot).
      const index = Math.min(activeGalleryIndex, Math.max(0, productImageCount - 1));
      if (productImageCount === 0 || activeGalleryIndex >= productImageCount) {
        const result = await uploadCatalogProductImage(product.id, file, 'replace');
        applyImageResult(result, 0);
        return;
      }
      if (index <= 0) {
        const result = await uploadCatalogProductImage(product.id, file, 'replace');
        applyImageResult(result, 0);
        return;
      }
      const galleryDoc = product.imageDocs?.[index - 1];
      if (!galleryDoc?.documentId) {
        throw new Error('Could not find this gallery photo to replace.');
      }
      const result = await uploadCatalogProductImage(product.id, file, 'replace', {
        documentId: galleryDoc.documentId,
      });
      applyImageResult(result, index);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not upload image.');
    } finally {
      setImageUploading(false);
    }
  };

  const handlePromoteCurrentImage = async () => {
    if (!product || !productEditMode || !editImages) return;
    if (activeGalleryIndex <= 0 || activeGalleryIndex >= productImageCount) return;
    const galleryDoc = product.imageDocs?.[activeGalleryIndex - 1];
    if (!galleryDoc?.documentId) {
      setImageError('Could not find this gallery photo.');
      return;
    }

    const ok = await confirm({
      title: 'Set as main photo?',
      message: 'This gallery photo becomes the main catalog image. The current main photo is replaced.',
      confirmLabel: 'Set as main',
    });
    if (!ok) return;

    setImageUploading(true);
    setImageError(null);
    setImageNotice(null);
    try {
      const result = await uploadCatalogProductImage(product.id, null, 'promote', {
        documentId: galleryDoc.documentId,
      });
      applyImageResult(result, 0);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not set main photo.');
    } finally {
      setImageUploading(false);
    }
  };

  const handleImageDelete = async () => {
    if (!product || !productEditMode || !editImages) return;
    if (productImageCount <= 0 || activeGalleryIndex >= productImageCount) return;

    const index = Math.min(activeGalleryIndex, productImageCount - 1);
    const imageUrl = galleryUrls[index] ?? '';
    const urlKey = imageUrl.split('?')[0] ?? imageUrl;
    const primaryKey = (product.imageUrl ?? galleryUrls[0] ?? '').split('?')[0] ?? '';
    const isPrimary = index === 0 || (primaryKey !== '' && urlKey === primaryKey);
    const galleryDoc = !isPrimary
      ? product.imageDocs?.find(doc => (doc.url.split('?')[0] ?? doc.url) === urlKey)
      : undefined;

    const ok = await confirm({
      title: isPrimary ? 'Delete main photo?' : 'Delete gallery photo?',
      message: isPrimary
        ? 'This removes the main catalog photo from Zoho and the app. Other gallery photos stay.'
        : 'This removes this gallery photo from Zoho and the app.',
      confirmLabel: 'Delete photo',
      destructive: true,
    });
    if (!ok) return;

    setImageDeleting(true);
    setImageError(null);
    setImageNotice(null);
    try {
      const result = await deleteCatalogProductImage(
        product.id,
        isPrimary
          ? {}
          : {
            ...(galleryDoc?.documentId ? { documentId: galleryDoc.documentId } : {}),
            ...(imageUrl ? { imageUrl } : {}),
          },
      );
      const focusIndex = Math.min(index, Math.max(0, result.imageUrls.length - 1));
      applyImageResult(result, focusIndex);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not delete image.');
    } finally {
      setImageDeleting(false);
    }
  };

  const imageBusy = imageUploading || imageDeleting || imageDownloading;

  const startProductEdit = () => {
    if (!product || !canEnterProductEdit) return;
    setEditName(product.name);
    setEditSku(product.sku ?? '');
    setEditRate(String(product.rate ?? ''));
    setEditMrpOverride(
      product.mrpOverride != null && Number(product.mrpOverride) > 0
        ? String(product.mrpOverride)
        : '',
    );
    setEditModelNumber(product.modelNumber ?? '');
    setEditApprovalNumber(product.approvalNumber ?? '');
    setEditSpareGroupId(product.spareGroupId ?? '');
    setEditGatcIds(normalizeGatcIdList(product.gatcStampingPriceIds));
    setEditPas(product.pas === true);
    setEditPasModelId(product.pasModelId ?? '');
    setEditCategoryId(product.categoryId ?? '');
    setDetailsError(null);
    setStatusError(null);
    setProductEditMode(true);
  };

  const cancelProductEdit = () => {
    setProductEditMode(false);
    setDetailsError(null);
    setStatusError(null);
    setEditName('');
    setEditSku('');
    setEditRate('');
    setEditMrpOverride('');
    setApplyingMrpEquation(false);
    setEditModelNumber('');
    setEditApprovalNumber('');
    setEditSpareGroupId('');
    setEditGatcIds([]);
    setEditPas(false);
    setEditPasModelId('');
    setEditCategoryId('');
    setCategoryOptions([]);
    setModelNumberOptions([]);
    setApprovalNumberOptions([]);
    setSpareGroupOptions([]);
  };

  const applyMrpEquation = async () => {
    if (!product || detailsSaving || applyingMrpEquation) return;
    const rate = Number(editRate);
    if (!Number.isFinite(rate) || rate < 0) {
      setDetailsError('Enter a valid price before applying the MRP equation.');
      return;
    }
    setApplyingMrpEquation(true);
    setDetailsError(null);
    try {
      const rules = await loadMrpRules();
      const selected = categoryOptions.find(cat => cat.id === editCategoryId);
      const categories = categoryOptions.length > 0
        ? categoryOptions
        : spareClassificationCategories;
      const groupRule = resolveMrpGroupRule(
        {
          categoryId: editCategoryId || product.categoryId,
          categoryName: selected?.name ?? product.categoryName,
        },
        rules,
        categories,
      );
      const mrp = calculateProductMrpInclGst(rate, product.taxPercentage, groupRule);
      setEditMrpOverride(String(mrp));
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : 'Could not apply MRP equation.');
    } finally {
      setApplyingMrpEquation(false);
    }
  };

  useEffect(() => {
    if (!productEditMode || !canEditProductDetails) return;

    let active = true;
    setCategoriesLoading(true);
    setOptionListsLoading(true);
    void fetchCatalog()
      .then(data => {
        if (!active) return;
        const sorted = [...data.categories]
          .filter(cat => cat.id)
          .sort((a, b) => {
            const orderDiff = a.displayOrder - b.displayOrder;
            if (orderDiff !== 0) return orderDiff;
            return a.name.localeCompare(b.name);
          });
        setCategoryOptions(sorted);
      })
      .catch(() => {
        if (active) setCategoryOptions([]);
      })
      .finally(() => {
        if (active) setCategoriesLoading(false);
      });

    if (isCategorizedProduct) {
      void Promise.all([
        loadModelNumbers(),
        loadApprovalNumberOptions(),
        loadGatcStampingPrices(),
      ])
        .then(([models, approvals, gatc]) => {
          if (!active) return;
          setModelNumberOptions(models);
          setApprovalNumberOptions(approvals);
          setGatcOptions(gatc);
        })
        .catch(() => {
          if (!active) return;
          setModelNumberOptions([]);
          setApprovalNumberOptions([]);
          setGatcOptions([]);
        })
        .finally(() => {
          if (active) setOptionListsLoading(false);
        });
    } else if (isSpareItem) {
      void loadSpareGroups()
        .then(groups => {
          if (!active) return;
          setSpareGroupOptions(groups);
        })
        .catch(() => {
          if (active) setSpareGroupOptions([]);
        })
        .finally(() => {
          if (active) setOptionListsLoading(false);
        });
    } else {
      setModelNumberOptions([]);
      setApprovalNumberOptions([]);
      setSpareGroupOptions([]);
      setGatcOptions([]);
      setOptionListsLoading(false);
    }

    return () => {
      active = false;
    };
  }, [productEditMode, canEditProductDetails, isCategorizedProduct, isSpareItem]);

  const handleSaveProductDetails = async () => {
    if (!product || !canEditProductDetails || detailsSaving) return;

    const name = editName.trim();
    const sku = editSku.trim();
    if (!name) {
      setDetailsError('Item name is required.');
      return;
    }
    if (!sku) {
      setDetailsError('Item SKU is required.');
      return;
    }

    const rate = Number(editRate);
    if (!Number.isFinite(rate) || rate < 0) {
      setDetailsError('Price must be a valid number.');
      return;
    }

    let mrpOverride: number | null = null;
    const mrpRaw = editMrpOverride.trim();
    if (mrpRaw) {
      const mrp = Number(mrpRaw);
      if (!Number.isFinite(mrp) || mrp < 0) {
        setDetailsError('MRP must be a valid number (or leave blank).');
        return;
      }
      mrpOverride = mrp === 0 ? null : Math.round(mrp * 100) / 100;
    }

    // Model / approval / GATC are shop (categorized non-spare) products only.
    // Spare group is spares only.
    const modelNumber = isCategorizedProduct
      ? (editModelNumber.trim() || null)
      : undefined;
    const approvalNumber = isCategorizedProduct
      ? (editApprovalNumber.trim() || null)
      : undefined;
    const gatcStampingPriceIds = isCategorizedProduct
      ? normalizeGatcIdList(editGatcIds)
      : undefined;
    const pas = isCategorizedProduct ? editPas : undefined;
    const pasModelId = isCategorizedProduct
      ? (editPas ? editPasModelId.trim() : null)
      : undefined;
    if (pas === true && !pasModelId) {
      setDetailsError('PAS requires a Model ID.');
      return;
    }
    const spareGroupId = isSpareItem
      ? (editSpareGroupId.trim() || null)
      : undefined;

    const nextCategoryId = editCategoryId.trim();
    const categoryChanged = nextCategoryId !== (product.categoryId ?? '');
    let nextCategoryName = product.categoryName ?? null;

    if (categoryChanged) {
      if (!nextCategoryId) {
        setDetailsError('Category is required.');
        return;
      }
      const selected = categoryOptions.find(cat => cat.id === nextCategoryId);
      if (!selected) {
        setDetailsError('Select a valid category.');
        return;
      }
      nextCategoryName = selected.name;
    }

    const roundedRate = Math.round(rate * 100) / 100;
    const prevMrp = product.mrpOverride != null && Number(product.mrpOverride) > 0
      ? Math.round(Number(product.mrpOverride) * 100) / 100
      : null;
    const zohoFieldsChanged = name !== product.name
      || sku !== (product.sku ?? '')
      || roundedRate !== Number(product.rate ?? 0)
      || mrpOverride !== prevMrp;
    const prevGatcIds = normalizeGatcIdList(product.gatcStampingPriceIds);
    const gatcChanged = gatcStampingPriceIds !== undefined
      && !sameGatcIdList(gatcStampingPriceIds, prevGatcIds);
    const pasChanged = pas !== undefined && pas !== (product.pas === true);
    const pasModelChanged = pasModelId !== undefined
      && (pasModelId || null) !== (product.pasModelId ?? null);
    const overlayFieldsChanged = (
      modelNumber !== undefined
      && modelNumber !== (product.modelNumber ?? null)
    ) || (
      approvalNumber !== undefined
      && approvalNumber !== (product.approvalNumber ?? null)
    ) || (
      spareGroupId !== undefined
      && spareGroupId !== (product.spareGroupId ?? null)
    ) || gatcChanged
      || pasChanged
      || pasModelChanged;

    if (!zohoFieldsChanged && !overlayFieldsChanged && !categoryChanged) {
      setProductEditMode(false);
      return;
    }

    setDetailsSaving(true);
    setDetailsError(null);
    try {
      if (categoryChanged && nextCategoryId && nextCategoryName) {
        await assignProductCategory(product.id, nextCategoryId, nextCategoryName);
      }

      const pasOverlay = (pasChanged || pasModelChanged)
        ? { pas: pas === true, pasModelId: pasModelId ?? null }
        : {};
      const overlayPayload = {
        ...(modelNumber !== undefined ? { modelNumber } : {}),
        ...(approvalNumber !== undefined ? { approvalNumber } : {}),
        ...(spareGroupId !== undefined ? { spareGroupId } : {}),
        ...(gatcStampingPriceIds !== undefined ? { gatcStampingPriceIds } : {}),
        ...pasOverlay,
      };

      const applyOverlayLocally = (
        overlays: {
          modelNumber?: string | null;
          approvalNumber?: string | null;
          spareGroupId?: string | null;
          gatcStampingPriceIds?: string[];
          pas?: boolean;
          pasModelId?: string | null;
        },
      ) => {
        setProduct(prev => (
          prev
            ? {
                ...prev,
                ...(modelNumber !== undefined
                  ? { modelNumber: overlays.modelNumber ?? modelNumber }
                  : {}),
                ...(approvalNumber !== undefined
                  ? { approvalNumber: overlays.approvalNumber ?? approvalNumber }
                  : {}),
                ...(spareGroupId !== undefined
                  ? { spareGroupId: overlays.spareGroupId ?? spareGroupId }
                  : {}),
                ...(gatcStampingPriceIds !== undefined
                  ? {
                      gatcStampingPriceIds:
                        overlays.gatcStampingPriceIds ?? gatcStampingPriceIds,
                    }
                  : {}),
                ...(pasChanged || pasModelChanged
                  ? {
                      pas: 'pas' in overlays ? overlays.pas === true : pas === true,
                      pasModelId: ('pas' in overlays ? overlays.pas === true : pas === true)
                        ? (overlays.pasModelId ?? pasModelId)
                        : null,
                    }
                  : {}),
                syncedAt: new Date().toISOString(),
                ...(categoryChanged
                  ? { categoryId: nextCategoryId, categoryName: nextCategoryName }
                  : {}),
              }
            : prev
        ));
      };

      const saveOverlaysIfNeeded = async (includeModelApproval: boolean) => {
        const payload = includeModelApproval
          ? overlayPayload
          : {
              ...(spareGroupId !== undefined ? { spareGroupId } : {}),
              ...(gatcStampingPriceIds !== undefined ? { gatcStampingPriceIds } : {}),
              ...pasOverlay,
            };
        const hasKeys = Object.keys(payload).length > 0;
        if (!hasKeys) return;
        // Only call when something in this payload actually changed.
        const needsCall = (
          includeModelApproval && (
            (modelNumber !== undefined && modelNumber !== (product.modelNumber ?? null))
            || (approvalNumber !== undefined
              && approvalNumber !== (product.approvalNumber ?? null))
          )
        ) || (
          spareGroupId !== undefined && spareGroupId !== (product.spareGroupId ?? null)
        ) || gatcChanged || pasChanged || pasModelChanged;
        if (!needsCall) return;
        const overlays = await updateCatalogProductOverlays(product.id, payload);
        applyOverlayLocally(overlays);
      };

      if (zohoFieldsChanged) {
        try {
          const saved = await updateCatalogProductDetails(product.id, {
            name,
            sku,
            rate: roundedRate,
            mrpOverride,
            ...(modelNumber !== undefined ? { modelNumber } : {}),
            ...(approvalNumber !== undefined ? { approvalNumber } : {}),
          });
          const syncedAt = new Date().toISOString();
          setProduct(prev => (
            prev
              ? {
                  ...prev,
                  name: saved.name,
                  sku: saved.sku,
                  rate: saved.rate ?? roundedRate,
                  mrpOverride: saved.mrpOverride ?? mrpOverride,
                  ...(modelNumber !== undefined
                    ? { modelNumber: saved.modelNumber ?? modelNumber }
                    : {}),
                  ...(approvalNumber !== undefined
                    ? { approvalNumber: saved.approvalNumber ?? approvalNumber }
                    : {}),
                  syncedAt,
                  ...(categoryChanged
                    ? { categoryId: nextCategoryId, categoryName: nextCategoryName }
                    : {}),
                }
              : prev
          ));
          // Spare group / GATC are overlays-only — still persist after Zoho save.
          await saveOverlaysIfNeeded(false);
        } catch (zohoErr) {
          // Zoho rate-limit / outage: still persist Firebase-only fields.
          if (overlayFieldsChanged) {
            await saveOverlaysIfNeeded(true);
            setDetailsError(
              `${zohoErr instanceof Error ? zohoErr.message : 'Zoho update failed.'} `
              + 'App-only fields were saved.',
            );
            setModelNumberOptions([]);
            setApprovalNumberOptions([]);
            setSpareGroupOptions([]);
            return;
          }
          throw zohoErr;
        }
      } else if (overlayFieldsChanged) {
        await saveOverlaysIfNeeded(true);
      } else if (categoryChanged) {
        setProduct(prev => (
          prev
            ? {
                ...prev,
                categoryId: nextCategoryId,
                categoryName: nextCategoryName,
                syncedAt: new Date().toISOString(),
              }
            : prev
        ));
      }

      setProductEditMode(false);
      setEditCategoryId('');
      setCategoryOptions([]);
      setModelNumberOptions([]);
      setApprovalNumberOptions([]);
      setEditGatcIds([]);
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : 'Could not save item details.');
    } finally {
      setDetailsSaving(false);
    }
  };

  const currentSlide = gallerySlides[activeGalleryIndex] ?? null;
  const firstGallerySlide = gallerySlides[0] ?? null;
  const onlyVideoSlide = gallerySlides.length === 1 && firstGallerySlide?.type === 'video'
    ? firstGallerySlide
    : null;
  const currentGalleryUrl = currentSlide?.type === 'image'
    ? currentSlide.url
    : (product?.imageUrl ?? null);

  const handleCarouselScroll = () => {
    const track = carouselRef.current;
    if (!track || gallerySlides.length <= 1) return;
    const slideWidth = track.clientWidth;
    if (slideWidth <= 0) return;
    const index = Math.round(track.scrollLeft / slideWidth);
    setActiveGalleryIndex(Math.min(Math.max(index, 0), gallerySlides.length - 1));
  };

  const scrollToGalleryIndex = (index: number) => {
    const track = carouselRef.current;
    if (!track) return;
    track.scrollTo({ left: index * track.clientWidth, behavior: 'smooth' });
    setActiveGalleryIndex(index);
  };

  const handleShareCurrentMedia = async () => {
    if (!product) return;
    if (currentSlide?.type !== 'video') {
      setWhatsappShareOpen(true);
      return;
    }
    setSharingMedia(true);
    try {
      await shareCatalogMediaFile({
        url: currentSlide.file.url,
        fileName: currentSlide.file.fileName,
        contentType: currentSlide.file.contentType,
        title: currentSlide.file.caption?.trim() || product.name,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setImageError(err instanceof Error ? err.message : 'Could not share video.');
    } finally {
      setSharingMedia(false);
    }
  };

  const handleShareBrochure = async () => {
    if (!brochureFile) return;
    setSharingMedia(true);
    setImageError(null);
    try {
      await shareCatalogMediaFile({
        url: brochureFile.url,
        fileName: brochureFile.fileName,
        contentType: brochureFile.contentType,
        title: brochureFile.caption?.trim() || 'Brochure',
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setImageError(err instanceof Error ? err.message : 'Could not share brochure.');
    } finally {
      setSharingMedia(false);
    }
  };

  const handleImageDownload = async () => {
    if (!product || !currentGalleryUrl) return;
    setImageDownloading(true);
    setImageError(null);
    setImageNotice(null);
    try {
      const destination = await downloadCatalogProductImage(currentGalleryUrl, {
        productName: product.name,
        sku: product.sku,
        productId: product.id,
      });
      if (destination === 'gallery') {
        setImageNotice('Saved to Photos in the YesWeigh album.');
      }
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not download image.');
    } finally {
      setImageDownloading(false);
    }
  };

  const handleSetInactive = async () => {
    if (!product || !canSetInactive || !productEditMode || statusUpdating || hiddenUpdating) return;

    const ok = await confirm({
      title: 'Set inactive on Zoho?',
      message: `“${product.name}” will be marked inactive in Zoho and removed from the dealer catalog.`,
      confirmLabel: 'Set inactive',
      destructive: true,
    });
    if (!ok) return;

    setStatusUpdating(true);
    setStatusError(null);
    try {
      await setCatalogProductStatus(product.id, 'inactive');
      onInactiveSuccess?.();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not set item inactive on Zoho.');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleToggleHiddenFromCatalogue = async () => {
    if (!product || !canSetInactive || !productEditMode || statusUpdating || hiddenUpdating) return;

    const hide = product.hiddenFromCatalog !== true;
    const actionLabel = hide ? 'Hide from products' : 'Show in products';
    const ok = await confirm({
      title: `${actionLabel}?`,
      message: hide
        ? `“${product.name}” will no longer appear in the dealer/public products browse. The item stays active in Zoho.`
        : `“${product.name}” will appear in products again.`,
      confirmLabel: actionLabel,
      destructive: hide,
    });
    if (!ok) return;

    setHiddenUpdating(true);
    setStatusError(null);
    try {
      const result = await setCatalogProductHidden(product.id, hide);
      setProduct(prev => (prev ? { ...prev, hiddenFromCatalog: result.hiddenFromCatalog } : prev));
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not update product visibility.');
    } finally {
      setHiddenUpdating(false);
    }
  };

  const handleToggleMerchFlag = async (flag: 'newArrival' | 'discontinuedSoon') => {
    if (
      !product
      || !canSetInactive
      || !productEditMode
      || statusUpdating
      || hiddenUpdating
      || merchUpdating
    ) {
      return;
    }

    const enable = product[flag] !== true;
    const label = flag === 'newArrival' ? 'New arrival' : 'Discontinued soon';
    const ok = await confirm({
      title: enable ? `Mark as ${label.toLowerCase()}?` : `Remove ${label.toLowerCase()}?`,
      message: enable
        ? `“${product.name}” will show a ${label.toLowerCase()} badge for every user, including all dealers.`
        : `The ${label.toLowerCase()} badge will be removed from “${product.name}”.`,
      confirmLabel: enable ? label : `Remove ${label.toLowerCase()}`,
    });
    if (!ok) return;

    setMerchUpdating(flag);
    setStatusError(null);
    try {
      const result = await setCatalogProductMerchFlag(product.id, flag, enable);
      setProduct(prev => (prev ? { ...prev, ...result } : prev));
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not update product flag.');
    } finally {
      setMerchUpdating(null);
    }
  };

  const handleSaveRestrictedSalesStates = async (states: string[]) => {
    if (
      !product
      || !canSetInactive
      || !productEditMode
      || statusUpdating
      || hiddenUpdating
      || merchUpdating
      || restrictionUpdating
    ) {
      return;
    }

    setRestrictionUpdating(true);
    setStatusError(null);
    try {
      const result = await setCatalogProductRestrictedSalesStates(product.id, states);
      setProduct(prev => (prev ? { ...prev, restrictedSalesStates: result.restrictedSalesStates } : prev));
      setRestrictionSheetOpen(false);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not update sales restrictions.');
    } finally {
      setRestrictionUpdating(false);
    }
  };

  if (error && !product) {
    return (
      <div className={`product-detail-page product-detail-page--${variant}`}>
        {variant === 'public' && (
          <button type="button" className="product-detail-page__back" onClick={goBack}>
            <ArrowLeft size={18} />
            <span>{backLabel}</span>
          </button>
        )}
        <div className="product-detail-page__error panel glass">
          <Package size={40} />
          <h2>Product unavailable</h2>
          <p className="text-muted">{error}</p>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className={`product-detail-page product-detail-page--${variant}`}>
        <div className="product-detail-page__loading">
          <div className="loader-ring" />
          <p className="text-muted">Loading product…</p>
        </div>
      </div>
    );
  }

  const specRows = [
    product.categoryName ? { label: 'Category', value: product.categoryName } : null,
    product.unit ? { label: 'Unit', value: product.unit } : null,
    detail?.hsn ? { label: 'HSN', value: detail.hsn } : null,
    detail?.taxName
      ? {
          label: 'Tax',
          value: `${detail.taxName}${detail.taxPercentage ? ` (${detail.taxPercentage}%)` : ''}`,
        }
      : null,
    detail?.preferredVendor ? { label: 'Vendor', value: detail.preferredVendor } : null,
  ].filter((row): row is { label: string; value: string } => Boolean(row));

  return (
    <div className={`product-detail-page product-detail-page--${variant}`} style={cardStyle}>
      {variant === 'public' && (
        <button type="button" className="product-detail-page__back" onClick={goBack}>
          <ArrowLeft size={18} />
          <span>{backLabel}</span>
        </button>
      )}

      <div className="product-detail-page__layout">
        <div className="product-detail-page__hero">
          <section className="product-detail-page__gallery">
            <div
              className={[
                'product-detail-page__image-stage',
                gallerySlides.length > 1 || currentSlide?.type === 'video'
                  ? 'product-detail-page__image-stage--carousel'
                  : '',
                currentSlide?.type === 'video' ? 'product-detail-page__image-stage--video' : '',
                canEnterProductEdit ? 'product-detail-page__image-stage--editable' : '',
                productEditMode ? 'product-detail-page__image-stage--editing' : '',
              ].filter(Boolean).join(' ')}
            >
              {currentSlide?.type !== 'video' && (product.sku?.trim() || showDetailQty) && (
                <div className="product-detail-page__image-top-left">
                  {product.sku?.trim() && (
                    <span className="product-detail-page__sku-badge" title={product.sku.trim()}>
                      {product.sku.trim()}
                    </span>
                  )}
                  {showDetailQty && (
                    <span
                      className="product-detail-page__zoho-stock-badge"
                      title={detailGridStockTitle}
                    >
                      <StockBadge status={detailGridStockStatus} variant="tile" iconOnly />
                      <StockQuantity
                        stock={detailGridStockQty}
                        unit={product.unit}
                        status={detailGridStockStatus}
                        compact
                      />
                    </span>
                  )}
                  {isDealerPortal && showDetailQty && dealerInboundQty > 0 && (
                    <span
                      className="catalog-product-card__inbound-chip catalog-product-card__inbound-chip--qty"
                      title={DEALER_ORDER_SCHEDULED_TITLE}
                    >
                      {formatStockQuantity(dealerInboundQty, product.unit)}
                    </span>
                  )}
                </div>
              )}
              {currentSlide?.type !== 'video' && stampingChipLines.length > 0 && (
                <div
                  className={[
                    'product-detail-page__image-bottom-left',
                    gallerySlides.length > 1 ? 'product-detail-page__image-bottom-left--carousel' : '',
                  ].filter(Boolean).join(' ')}
                >
                  <div
                    className="product-detail-page__stamping-chip"
                    aria-label="Stamping"
                  >
                    <StampingShieldIcon size={18} aria-hidden />
                    <div className="product-detail-page__stamping-chip-lines">
                      {stampingChipLines.map(line => (
                        <span key={line.id} className="product-detail-page__stamping-chip-line">
                          {line.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {currentSlide?.type !== 'video' && (product.modelNumber?.trim()
                || product.approvalNumber?.trim()
                || product.pas === true
                || gallerySlides.length > 1) && (
                <div
                  className={[
                    'product-detail-page__image-bottom-right',
                    gallerySlides.length > 1 ? 'product-detail-page__image-bottom-right--carousel' : '',
                  ].filter(Boolean).join(' ')}
                >
                  {product.modelNumber?.trim() && (
                    <span
                      className="product-detail-page__model-badge"
                      title={product.modelNumber.trim()}
                    >
                      {product.modelNumber.trim()}
                    </span>
                  )}
                  {product.approvalNumber?.trim() && (
                    <span
                      className="product-detail-page__model-badge"
                      title={product.approvalNumber.trim()}
                    >
                      {product.approvalNumber.trim()}
                    </span>
                  )}
                  {product.pas === true && (
                    <span
                      className="product-detail-page__model-badge product-detail-page__pas-badge"
                      title={
                        product.pasModelId?.trim()
                          ? `PAS model ID ${product.pasModelId.trim()}`
                          : 'Pre allotted serial number'
                      }
                    >
                      PAS
                      {product.pasModelId?.trim() ? ` ${product.pasModelId.trim()}` : ''}
                    </span>
                  )}
                  {gallerySlides.length > 1 && (
                    <span className="product-detail-page__carousel-count" aria-hidden>
                      {activeGalleryIndex + 1}/{gallerySlides.length}
                    </span>
                  )}
                </div>
              )}
              <div className="product-detail-page__hero-actions">
                {currentSlide?.type !== 'video' && !productEditMode && brochureFile && (
                  <button
                    type="button"
                    className="product-detail-page__edit-details-btn product-detail-page__brochure-btn"
                    title="Open brochure"
                    aria-label="Open brochure"
                    onClick={() => setBrochurePreviewOpen(true)}
                  >
                    <Share2 size={16} />
                  </button>
                )}
                {!productEditMode && (
                  <button
                    type="button"
                    className="product-detail-page__edit-details-btn product-detail-page__whatsapp-btn"
                    title={currentSlide?.type === 'video' ? 'Share video' : 'Share product image'}
                    aria-label={currentSlide?.type === 'video' ? 'Share video' : 'Share product image'}
                    disabled={sharingMedia}
                    onClick={() => void handleShareCurrentMedia()}
                  >
                    <Share2 size={16} />
                  </button>
                )}
                {currentSlide?.type !== 'video' && canEnterProductEdit && (
                  <button
                    type="button"
                    className={[
                      'product-detail-page__edit-details-btn',
                      productEditMode ? 'is-active' : '',
                    ].filter(Boolean).join(' ')}
                    title={productEditMode ? 'Done editing' : (canEditProductDetails ? 'Edit item details' : 'Edit product image')}
                    aria-label={productEditMode ? 'Done editing' : (canEditProductDetails ? 'Edit item details' : 'Edit product image')}
                    aria-pressed={productEditMode}
                    onClick={() => (productEditMode ? cancelProductEdit() : startProductEdit())}
                  >
                    {productEditMode ? <X size={16} aria-hidden /> : <Pencil size={16} aria-hidden />}
                  </button>
                )}
              </div>
              {gallerySlides.length > 1 ? (
                <>
                  <div
                    ref={carouselRef}
                    className="product-detail-page__carousel"
                    onScroll={handleCarouselScroll}
                    role="region"
                    aria-label="Product photos and videos"
                  >
                    {gallerySlides.map((slide, index) => (
                      <div
                        key={slide.type === 'image' ? `${slide.url}-${index}` : slide.file.id}
                        className={[
                          'product-detail-page__carousel-slide',
                          slide.type === 'video' ? 'product-detail-page__carousel-slide--video' : '',
                        ].filter(Boolean).join(' ')}
                      >
                        {slide.type === 'image' ? (
                          <CategoryThumbnail
                            src={slide.url}
                            knockout={false}
                            priority={index === 0}
                            size="detail"
                          />
                        ) : (
                          <CatalogVideoPlayer
                            src={slide.file.url}
                            playing={playingVideoId === slide.file.id}
                            onPlay={() => setPlayingVideoId(slide.file.id)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  {currentSlide?.type !== 'video' && (
                  <div
                    className="product-detail-page__carousel-dots"
                    role="tablist"
                    aria-label="Photo and video navigation"
                  >
                    {gallerySlides.map((slide, index) => (
                      <button
                        key={slide.type === 'image' ? `${slide.url}-${index}` : slide.file.id}
                        type="button"
                        role="tab"
                        className={[
                          'product-detail-page__carousel-dot',
                          index === activeGalleryIndex ? 'is-active' : '',
                          slide.type === 'video' ? 'product-detail-page__carousel-dot--video' : '',
                        ].filter(Boolean).join(' ')}
                        aria-label={
                          slide.type === 'video'
                            ? `Video ${index + 1} of ${gallerySlides.length}`
                            : `Image ${index + 1} of ${gallerySlides.length}`
                        }
                        aria-selected={index === activeGalleryIndex}
                        onClick={() => scrollToGalleryIndex(index)}
                      />
                    ))}
                  </div>
                  )}
                </>
              ) : onlyVideoSlide ? (
                <div className="product-detail-page__carousel-slide product-detail-page__carousel-slide--video product-detail-page__carousel-slide--single">
                  <CatalogVideoPlayer
                    src={onlyVideoSlide.file.url}
                    playing={playingVideoId === onlyVideoSlide.file.id}
                    onPlay={() => setPlayingVideoId(onlyVideoSlide.file.id)}
                  />
                </div>
              ) : galleryUrls.length === 1 ? (
                <CategoryThumbnail src={galleryUrls[0]} knockout={false} priority size="detail" />
              ) : (
                <Package size={72} className="product-detail-page__placeholder" aria-hidden />
              )}
              {productEditMode && editImages && currentSlide?.type !== 'video' && (
                <div className="product-detail-page__image-actions-wrap">
                  <p className="product-detail-page__image-actions-hint">
                    {`Photo ${activeGalleryIndex + 1}/${Math.max(1, galleryUrls.length)} · Upload/Camera = replace · Add = new`}
                  </p>
                  <div className="product-detail-page__image-actions">
                    {galleryUrls.length > 0 && (
                      <button
                        type="button"
                        className="product-detail-page__image-action"
                        title="Download this photo"
                        aria-label="Download this photo"
                        disabled={imageBusy}
                        onClick={() => void handleImageDownload()}
                      >
                        {imageDownloading
                          ? <RefreshCw size={18} className="spin-icon" aria-hidden />
                          : <Download size={18} aria-hidden />}
                      </button>
                    )}
                    <button
                      type="button"
                      className="product-detail-page__image-action"
                      title={
                        productImageCount === 0
                          ? 'Upload main photo'
                          : activeGalleryIndex === 0
                            ? 'Replace main photo'
                            : 'Replace this photo'
                      }
                      aria-label={
                        productImageCount === 0
                          ? 'Upload main photo'
                          : activeGalleryIndex === 0
                            ? 'Replace main photo'
                            : 'Replace this photo'
                      }
                      disabled={imageBusy}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      {imageUploading
                        ? <RefreshCw size={18} className="spin-icon" aria-hidden />
                        : <Upload size={18} aria-hidden />}
                    </button>
                    <button
                      type="button"
                      className="product-detail-page__image-action"
                      title="Add new photo"
                      aria-label="Add new photo"
                      disabled={imageBusy}
                      onClick={() => addImageInputRef.current?.click()}
                    >
                      <ImagePlus size={18} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="product-detail-page__image-action"
                      title={
                        productImageCount === 0
                          ? 'Capture main photo'
                          : 'Capture to replace this photo'
                      }
                      aria-label={
                        productImageCount === 0
                          ? 'Capture main photo'
                          : 'Capture to replace this photo'
                      }
                      disabled={imageBusy}
                      onClick={() => captureInputRef.current?.click()}
                    >
                      <Camera size={18} aria-hidden />
                    </button>
                    {activeGalleryIndex > 0 && activeGalleryIndex < productImageCount && (
                      <button
                        type="button"
                        className="product-detail-page__image-action"
                        title="Set as main photo"
                        aria-label="Set as main photo"
                        disabled={imageBusy}
                        onClick={() => void handlePromoteCurrentImage()}
                      >
                        <Star size={18} aria-hidden />
                      </button>
                    )}
                    {productImageCount > 0 && activeGalleryIndex < productImageCount && (
                      <button
                        type="button"
                        className="product-detail-page__image-action product-detail-page__image-action--danger"
                        title="Delete this photo"
                        aria-label="Delete this photo"
                        disabled={imageBusy}
                        onClick={() => void handleImageDelete()}
                      >
                        {imageDeleting
                          ? <RefreshCw size={18} className="spin-icon" aria-hidden />
                          : <Trash2 size={18} aria-hidden />}
                      </button>
                    )}
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="product-detail-page__image-input"
                      aria-label="Replace this photo"
                      onChange={e => void handleImagePick(e, 'replace')}
                    />
                    <input
                      ref={addImageInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="product-detail-page__image-input"
                      aria-label="Add new photo"
                      onChange={e => void handleImagePick(e, 'add')}
                    />
                    <input
                      ref={captureInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="product-detail-page__image-input"
                      aria-label="Capture to replace this photo"
                      onChange={e => void handleImagePick(e, 'replace')}
                    />
                  </div>
                </div>
              )}
            </div>
            {imageError && (
              <p className="product-detail-page__image-error text-sm">{imageError}</p>
            )}
            {imageNotice && (
              <p className="product-detail-page__image-notice text-sm">{imageNotice}</p>
            )}
          </section>

          <CatalogMerchBadges
            product={product}
            className="catalog-merch-badges--under-photo catalog-merch-badges--detail-under"
          />

          <section className="product-detail-page__basics">
            {product.categoryName && (
              <p className="product-detail-page__breadcrumb">
                <Tag size={13} aria-hidden />
                <span>{product.categoryName}</span>
                <ChevronRight size={14} aria-hidden />
                <span>{isSpareItem ? 'Spare' : 'Product'}</span>
              </p>
            )}

            {!product.categoryName && isSpareItem && (
              <p className="product-detail-page__breadcrumb">
                <Tag size={13} aria-hidden />
                <span>Uncategorized spare</span>
              </p>
            )}

            <div className={`product-detail-page__title-row${productEditMode && canEditProductDetails ? ' product-detail-page__title-row--edit' : ''}`}>
              <h1 ref={titleRef} className="product-detail-page__title">
                {productEditMode && canEditProductDetails ? (
                  <input
                    type="text"
                    className="product-detail-page__title-input"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    disabled={detailsSaving}
                    aria-label="Item name"
                  />
                ) : (
                  formatProductTitle(product.name)
                )}
              </h1>
              {!productEditMode && (canEditProductDetails || showAuditedStock) && (
                <button
                  type="button"
                  className="product-detail-page__title-print"
                  title="Print product label"
                  aria-label={
                    isCategorizedProduct
                      ? 'Print product label'
                      : 'Print Genuine Spare product label'
                  }
                  onClick={() => {
                    void productPackLabelFieldsFromCatalog(product, user?.displayName).then(
                      setPrintLabelFields,
                    );
                  }}
                >
                  <Printer size={16} aria-hidden />
                </button>
              )}
              {!productEditMode && (
                <div
                  className="product-detail-page__title-price"
                  aria-label={showDealerChargePrice ? 'Dealer price' : 'MRP'}
                >
                  <div className="product-detail-page__title-price-amount">
                    {isDealerPortal ? (
                      showDealerChargePrice ? (
                        <DealerPriceDisplay
                          listRate={
                            ownerSpareUsesMrpAsList
                              ? dealerMrpState.mrp!
                              : product.rate
                          }
                          pricing={dealerPricing}
                          iconSize={16}
                          showSlabs
                          trailing={
                            isSpareItem && canEditDealerMrp ? (
                              <DealerMrpEditButton
                                productId={product.id}
                                catalogMrp={
                                  catalogMrp
                                    ?? (Number(product.rate) > 0
                                      ? Math.round(Number(product.rate) * 100) / 100
                                      : null)
                                }
                                dealerMrp={dealerMrpState.mrp}
                              />
                            ) : null
                          }
                        />
                      ) : (
                        <CatalogMrpLabel mrp={displayedMrp} iconSize={16} />
                      )
                    ) : (
                      <>
                        <IndianRupee size={16} strokeWidth={2.5} aria-hidden />
                        <span>
                          {formatCurrencyWhole(product.rate).replace('₹', '').trim()}
                        </span>
                      </>
                    )}
                  </div>
                  {showDealerChargePrice ? (
                    <span className="product-detail-page__title-price-gst">+GST</span>
                  ) : null}
                  {(
                    (!isSpareItem && showDealerChargePrice && (displayedMrp != null || isDealerPortal))
                    || (isDealerPortal && staffTeam === 'service' && isSpareItem && displayedMrp != null)
                    || (!isDealerPortal && displayedMrp != null)
                  ) && (
                    <span className="product-detail-page__title-price-mrp">
                      <span className="product-detail-page__title-price-mrp-label">MRP</span>
                      {displayedMrp != null ? (
                        <span className="product-detail-page__title-price-mrp-amount">
                          <IndianRupee size={14} strokeWidth={2.5} aria-hidden />
                          {displayedMrp.toLocaleString('en-IN', {
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      ) : (
                        <span className="product-detail-page__title-price-mrp-amount product-detail-page__title-price-mrp-amount--empty">
                          Set
                        </span>
                      )}
                      {canEditDealerMrp ? (
                        <DealerMrpEditButton
                          productId={product.id}
                          catalogMrp={catalogMrp}
                          dealerMrp={dealerMrpState.mrp}
                        />
                      ) : null}
                    </span>
                  )}
                </div>
              )}
            </div>

            {productEditMode && canEditProductDetails ? (
              <div className="product-detail-page__edit-grid">
                <div className="product-detail-page__edit-row">
                  <label className="product-detail-page__title-price product-detail-page__title-price--edit">
                    <span className="product-detail-page__sku-label">Price</span>
                    <div className="product-detail-page__title-price-amount">
                      <IndianRupee size={16} strokeWidth={2.5} aria-hidden />
                      <DecimalTextInput
                        className="product-detail-page__rate-input"
                        value={editRate}
                        onChange={setEditRate}
                        disabled={detailsSaving}
                        aria-label="Dealer price"
                      />
                    </div>
                    <span className="product-detail-page__title-price-gst">+GST</span>
                  </label>
                  <div className="product-detail-page__title-price product-detail-page__title-price--edit">
                    <div className="product-detail-page__mrp-heading">
                      <span className="product-detail-page__sku-label">MRP</span>
                      <button
                        type="button"
                        className="product-detail-page__mrp-equation-link"
                        disabled={detailsSaving || applyingMrpEquation}
                        onClick={() => void applyMrpEquation()}
                        title="Fill MRP from Product settings equation for this product or spare"
                      >
                        {applyingMrpEquation ? 'Applying…' : 'Apply equation'}
                      </button>
                    </div>
                    <label className="product-detail-page__title-price-amount">
                      <IndianRupee size={16} strokeWidth={2.5} aria-hidden />
                      <DecimalTextInput
                        className="product-detail-page__rate-input"
                        value={editMrpOverride}
                        onChange={setEditMrpOverride}
                        disabled={detailsSaving || applyingMrpEquation}
                        aria-label="MRP"
                      />
                    </label>
                  </div>
                </div>

                <div className="product-detail-page__edit-row">
                  <label className="product-detail-page__sku-field">
                    <span className="product-detail-page__sku-label">SKU</span>
                    <input
                      type="text"
                      className="product-detail-page__sku-input"
                      value={editSku}
                      onChange={e => setEditSku(e.target.value)}
                      disabled={detailsSaving}
                      aria-label="Item SKU"
                    />
                  </label>
                  <label className="product-detail-page__sku-field">
                    <span className="product-detail-page__sku-label">Category</span>
                    <select
                      className="product-detail-page__category-select"
                      value={editCategoryId}
                      onChange={e => setEditCategoryId(e.target.value)}
                      disabled={detailsSaving || categoriesLoading}
                      aria-label="Item category"
                    >
                      <option value="">
                        {categoriesLoading ? 'Loading categories…' : 'Select category'}
                      </option>
                      {categoryOptions.map(cat => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {(isCategorizedProduct || isSpareItem) && (
                  <div className="product-detail-page__edit-row">
                    {isCategorizedProduct && (
                      <>
                        <label className="product-detail-page__sku-field">
                          <span className="product-detail-page__sku-label">Model number</span>
                          <select
                            className="product-detail-page__category-select"
                            value={editModelNumber}
                            onChange={e => setEditModelNumber(e.target.value)}
                            disabled={detailsSaving || optionListsLoading}
                            aria-label="Model number"
                          >
                            <option value="">
                              {optionListsLoading ? 'Loading…' : 'None'}
                            </option>
                            {modelNumberOptions.map(opt => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                            {editModelNumber
                              && !modelNumberOptions.includes(editModelNumber) && (
                              <option value={editModelNumber}>{editModelNumber}</option>
                            )}
                          </select>
                        </label>
                        <label className="product-detail-page__sku-field">
                          <span className="product-detail-page__sku-label">Approval number</span>
                          <select
                            className="product-detail-page__category-select"
                            value={editApprovalNumber}
                            onChange={e => setEditApprovalNumber(e.target.value)}
                            disabled={detailsSaving || optionListsLoading}
                            aria-label="Approval number"
                          >
                            <option value="">
                              {optionListsLoading ? 'Loading…' : 'None'}
                            </option>
                            {approvalNumberOptions.map(opt => (
                              <option key={opt.value} value={opt.value}>{opt.value}</option>
                            ))}
                            {editApprovalNumber
                              && !approvalNumberOptions.some(opt => opt.value === editApprovalNumber) && (
                              <option value={editApprovalNumber}>{editApprovalNumber}</option>
                            )}
                          </select>
                        </label>
                      </>
                    )}
                    {isSpareItem && (
                      <label className="product-detail-page__sku-field product-detail-page__edit-row-span">
                        <span className="product-detail-page__sku-label">Spare group</span>
                        <select
                          className="product-detail-page__category-select"
                          value={editSpareGroupId}
                          onChange={e => setEditSpareGroupId(e.target.value)}
                          disabled={detailsSaving || optionListsLoading}
                          aria-label="Spare group"
                        >
                          <option value="">
                            {optionListsLoading ? 'Loading…' : 'Unassigned'}
                          </option>
                          {spareGroupOptions.map(opt => (
                            <option key={opt.id} value={opt.id}>{opt.name}</option>
                          ))}
                          {editSpareGroupId
                            && !spareGroupOptions.some(opt => opt.id === editSpareGroupId) && (
                            <option value={editSpareGroupId}>{editSpareGroupId}</option>
                          )}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                {isCategorizedProduct && (
                  <div className="product-detail-page__edit-row">
                    <div className="product-detail-page__sku-field product-detail-page__edit-row-span product-detail-page__pas">
                      <div className="product-detail-page__pas-head">
                        <span className="product-detail-page__pas-copy">
                          <strong>PAS</strong>
                          <em>Pre allotted serial number — YesGATC product bank</em>
                        </span>
                        <button
                          type="button"
                          className={`product-detail-page__pas-switch${editPas ? ' is-on' : ''}`}
                          role="switch"
                          aria-checked={editPas}
                          aria-label="PAS pre allotted serial number"
                          disabled={detailsSaving}
                          onClick={() => setEditPas(on => !on)}
                        >
                          <span className="product-detail-page__pas-knob" aria-hidden />
                        </button>
                      </div>
                      {editPas && (
                        <label className="product-detail-page__sku-field">
                          <span className="product-detail-page__sku-label">Model ID</span>
                          <input
                            type="text"
                            className="product-detail-page__sku-input"
                            value={editPasModelId}
                            onChange={e => setEditPasModelId(e.target.value)}
                            disabled={detailsSaving}
                            required
                            autoComplete="off"
                            placeholder="Required"
                            aria-label="PAS model ID"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                )}

                {isCategorizedProduct && (
                  <div className="product-detail-page__edit-row">
                    <div className="product-detail-page__sku-field product-detail-page__edit-row-span">
                      <span className="product-detail-page__sku-label">Stamping</span>
                      <p className="product-detail-page__gatc-hint">
                        Select none, one, or many stamping ranges.
                      </p>
                      {optionListsLoading ? (
                        <p className="product-detail-page__gatc-hint">Loading stamping options…</p>
                      ) : gatcOptions.length === 0 ? (
                        <p className="product-detail-page__gatc-hint">
                          No stamping entries in Product settings yet.
                        </p>
                      ) : (
                        <div className="product-detail-page__gatc-options" role="group" aria-label="Stamping">
                          {gatcOptions.map(opt => {
                            const selected = editGatcIds.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={`product-detail-page__gatc-option${selected ? ' is-selected' : ''}`}
                                disabled={detailsSaving}
                                aria-pressed={selected}
                                onClick={() => {
                                  setEditGatcIds(prev => (
                                    selected
                                      ? prev.filter(id => id !== opt.id)
                                      : [...prev, opt.id]
                                  ));
                                }}
                              >
                                {formatGatcOptionLabel(opt)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {!productEditMode && isSpareItem && (
              <div className="product-detail-page__meta-chips">
                <p className="product-detail-page__sku">
                  Group:{' '}
                  {spareGroupOptions.find(g => g.id === product.spareGroupId)?.name
                    || product.spareGroupId
                    || 'Unassigned'}
                </p>
              </div>
            )}

            {productEditMode && canEditProductDetails && (
              <>
                {detailsError && (
                  <p className="product-detail-page__details-error text-sm">{detailsError}</p>
                )}
                {statusError && (
                  <p className="product-detail-page__status-error text-sm">{statusError}</p>
                )}
                <div className="product-detail-page__details-edit-actions">
                  <div className="product-detail-page__details-edit-actions-row">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm product-detail-page__details-edit-save"
                      disabled={detailsSaving || imageBusy || categoriesLoading}
                      onClick={() => void handleSaveProductDetails()}
                    >
                      {detailsSaving
                        ? <RefreshCw size={15} className="spin-icon" aria-hidden />
                        : <Save size={15} aria-hidden />}
                      {detailsSaving ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm product-detail-page__details-edit-cancel"
                      disabled={detailsSaving || imageBusy}
                      onClick={cancelProductEdit}
                    >
                      Cancel
                    </button>
                  </div>
                  {canSetInactive && (isCategorizedProduct || isSpareItem) && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm product-detail-page__inactive-btn product-detail-page__details-edit-inactive"
                        onClick={() => void handleSetInactive()}
                        disabled={statusUpdating || hiddenUpdating || Boolean(merchUpdating) || restrictionUpdating || detailsSaving || imageBusy}
                      >
                        {statusUpdating
                          ? <RefreshCw size={15} className="spin-icon" aria-hidden />
                          : <Ban size={15} aria-hidden />}
                        Set inactive on Zoho
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm product-detail-page__inactive-btn product-detail-page__details-edit-inactive"
                        onClick={() => void handleToggleHiddenFromCatalogue()}
                        disabled={statusUpdating || hiddenUpdating || Boolean(merchUpdating) || restrictionUpdating || detailsSaving || imageBusy}
                      >
                        {hiddenUpdating
                          ? <RefreshCw size={15} className="spin-icon" aria-hidden />
                          : product.hiddenFromCatalog === true
                            ? <Eye size={15} aria-hidden />
                            : <EyeOff size={15} aria-hidden />}
                        {product.hiddenFromCatalog === true
                          ? 'Show in products'
                          : 'Hide from products'}
                      </button>
                      <button
                        type="button"
                        className={[
                          'btn btn-sm product-detail-page__details-edit-inactive product-detail-page__merch-btn product-detail-page__merch-btn--new',
                          product.newArrival === true ? 'is-active' : '',
                        ].filter(Boolean).join(' ')}
                        onClick={() => void handleToggleMerchFlag('newArrival')}
                        disabled={statusUpdating || hiddenUpdating || Boolean(merchUpdating) || restrictionUpdating || detailsSaving || imageBusy}
                      >
                        {merchUpdating === 'newArrival'
                          ? <RefreshCw size={15} className="spin-icon" aria-hidden />
                          : <Sparkles size={15} aria-hidden />}
                        {product.newArrival === true ? 'Remove new arrival' : 'New arrival'}
                      </button>
                      <button
                        type="button"
                        className={[
                          'btn btn-sm product-detail-page__details-edit-inactive product-detail-page__merch-btn product-detail-page__merch-btn--soon',
                          product.discontinuedSoon === true ? 'is-active' : '',
                        ].filter(Boolean).join(' ')}
                        onClick={() => void handleToggleMerchFlag('discontinuedSoon')}
                        disabled={statusUpdating || hiddenUpdating || Boolean(merchUpdating) || restrictionUpdating || detailsSaving || imageBusy}
                      >
                        {merchUpdating === 'discontinuedSoon'
                          ? <RefreshCw size={15} className="spin-icon" aria-hidden />
                          : <AlertTriangle size={15} aria-hidden />}
                        {product.discontinuedSoon === true
                          ? 'Remove discontinued soon'
                          : 'Discontinued soon'}
                      </button>
                      <button
                        type="button"
                        className={[
                          'btn btn-sm product-detail-page__details-edit-inactive product-detail-page__merch-btn product-detail-page__restriction-btn',
                          (product.restrictedSalesStates?.length ?? 0) > 0 ? 'is-active' : '',
                        ].filter(Boolean).join(' ')}
                        onClick={() => setRestrictionSheetOpen(true)}
                        disabled={statusUpdating || hiddenUpdating || Boolean(merchUpdating) || restrictionUpdating || detailsSaving || imageBusy}
                      >
                        {restrictionUpdating
                          ? <RefreshCw size={15} className="spin-icon" aria-hidden />
                          : <MapPin size={15} aria-hidden />}
                        {(product.restrictedSalesStates?.length ?? 0) > 0
                          ? `Restriction (${product.restrictedSalesStates?.length})`
                          : 'Restriction'}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </section>
        </div>

        <section className="product-detail-page__main">
          {summaryColumns.length > 0 && (
            <div className="product-detail-page__summary-panel">
              <div
                className="product-detail-page__summary-table"
                style={{ '--stock-cols': summaryColumns.length } as React.CSSProperties}
                role="table"
                aria-label="Stock summary"
              >
                <div className="product-detail-page__summary-stock-labels" role="row">
                  {summaryColumns.map(col => (
                    <div
                      key={col.key}
                      role="columnheader"
                      className={[
                        'product-detail-page__summary-cell',
                        'product-detail-page__summary-cell--label',
                        `product-detail-page__summary-cell--${col.tone}`,
                        col.diffState ? `is-${col.diffState}` : '',
                      ].filter(Boolean).join(' ')}
                    >
                      <span className="product-detail-page__summary-label-full">{col.label}</span>
                      <span className="product-detail-page__summary-label-short">{col.shortLabel}</span>
                    </div>
                  ))}
                </div>
                <div className="product-detail-page__summary-stock-values" role="row">
                  {summaryColumns.map(col => (
                    <div
                      key={col.key}
                      role="cell"
                      className={[
                        'product-detail-page__summary-cell',
                        'product-detail-page__summary-cell--value',
                        `product-detail-page__summary-cell--${col.tone}`,
                        col.diffState ? `is-${col.diffState}` : '',
                        col.key === 'nc' && showAuditedStock ? 'product-detail-page__summary-cell--nc-action' : '',
                      ].filter(Boolean).join(' ')}
                      onClick={col.key === 'nc' && showAuditedStock ? () => scrollToNcSection() : undefined}
                      onKeyDown={col.key === 'nc' && showAuditedStock ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          scrollToNcSection();
                        }
                      } : undefined}
                      tabIndex={col.key === 'nc' && showAuditedStock ? 0 : undefined}
                      title={col.key === 'nc' ? 'Open Non-Conformance' : undefined}
                    >
                      {renderStockValue(col.key)}
                    </div>
                  ))}
                </div>
              </div>

              {loading && showStockQuantity && !isDealerPortal && (
                <p className="product-detail-page__loading-note">Updating Zoho stock…</p>
              )}
            </div>
          )}

          {showAuditedStock && activeInventorySites.length > 0 && product && (
            <div className="product-detail-page__stock-locations product-detail-page__stock-locations--summary">
              {openAuditCycles != null && detailOpenCycles.length > 0 && (
                <div className="product-detail-page__audit-cycle-banner">
                  {zohoMovedDuringOpenCycle && (
                    <p className="product-detail-page__audit-cycle-warn text-sm">
                      Zoho stock changed since the last physical count. Sales keep Diff locked. Goods-receipt inbound is pending until it posts in Zoho, then the prior variance remains.
                    </p>
                  )}
                  {auditedLiveMismatch && canEditHeadOffice && (
                    <div className="product-detail-page__audit-cycle-refresh">
                      <p className="product-detail-page__audit-cycle-warn text-sm">
                        {summaryAuditedQty != null && summaryAuditedQty < 0 && (livePhysicalQty ?? 0) > 0
                          ? `Audited (${summaryAuditedQty}) does not match live locations (${livePhysicalQty ?? 0}). Update from locations after the Head Office receive.`
                          : `Live locations (${livePhysicalQty ?? 0}) differ from the last warehouse count (${Number(product?.auditSnapshot?.headOfficeQtyAtAudit ?? 0) + Number(product?.auditSnapshot?.cochinQtyAtAudit ?? 0)}). Bins were linked or changed after the last count refresh.`}
                      </p>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={auditRefreshBusy}
                        onClick={() => void handleRefreshAuditedFromLocations()}
                      >
                        {auditRefreshBusy ? 'Updating…' : 'Update audited from locations'}
                      </button>
                      {auditRefreshError && (
                        <p className="text-sm product-detail-page__audit-cycle-warn">{auditRefreshError}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
              {openAuditCycles != null && detailOpenCycles.length === 0 && (
                <p className="product-detail-page__audit-cycle-lock text-muted text-sm">
                  No open audit cycle for {activeInventorySites.map(site => auditCycleSiteLabel(site)).join(' / ')} — counting locked.
                </p>
              )}
              {activeInventorySites.map(site => (
                <ProductSiteStockLocations
                  key={site}
                  product={product as CatalogProductDetail}
                  siteConfig={CATALOG_INVENTORY_SITE_CONFIG[site]}
                  auditItems={site === 'head_office' ? auditItems : []}
                  cochinRecord={site === 'cochin' ? cochinRecord : null}
                  headOfficeRecord={site === 'head_office' ? headOfficeRecord : null}
                  canEditCochin={canEditCochin}
                  canEditHeadOffice={canEditHeadOffice}
                  editorUid={user?.uid ?? ''}
                  editorName={user?.displayName}
                  onCochinSaved={record => {
                    setCochinRecord(record);
                    void fetchCatalogProductDetail(product.id).then(detail => {
                      if (detail) setProduct(detail);
                    }).catch(() => undefined);
                  }}
                  onHeadOfficeSaved={items => {
                    setAuditItems(items);
                    void fetchCatalogProductDetail(product.id).then(detail => {
                      if (detail) setProduct(detail);
                    }).catch(() => undefined);
                  }}
                  onHeadOfficeZeroStockSaved={record => {
                    setHeadOfficeRecord(record);
                    void fetchCatalogProductDetail(product.id).then(detail => {
                      if (detail) setProduct(detail);
                    }).catch(() => undefined);
                  }}
                />
              ))}
              {isSpareItem ? (
                <ProductSpareIndentBlock
                  product={product as CatalogProductDetail}
                  canCreate={canEditCochin}
                  actorUid={user?.uid ?? ''}
                  actorName={user?.displayName || 'Staff'}
                />
              ) : null}
            </div>
          )}

          {showAuditedStock && isSpareItem && product && activeInventorySites.length === 0 && (
            <div className="product-detail-page__stock-locations">
              <ProductSpareIndentBlock
                product={product}
                canCreate={canEditCochin}
                actorUid={user?.uid ?? ''}
                actorName={user?.displayName || 'Staff'}
              />
            </div>
          )}

          {showCartActions && product && (!isCartable || isCartable(product)) && (
            <>
            <div className="product-detail-page__cart">
              <div className="product-detail-page__qty" aria-label="Quantity">
                <button
                  type="button"
                  className="product-detail-page__qty-btn"
                  onClick={() => bumpQuantity(-1)}
                  disabled={!dealerCanAdd || parseQuantity(quantityText) <= 1}
                  aria-label="Decrease quantity"
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  className="product-detail-page__qty-input"
                  value={quantityText}
                  onChange={e => {
                    const value = e.target.value;
                    if (value === '' || /^\d+$/.test(value)) {
                      setQuantityText(value);
                    }
                  }}
                  onBlur={commitQuantityText}
                  onFocus={e => e.target.select()}
                  disabled={!dealerCanAdd}
                  aria-label="Quantity"
                />
                <button
                  type="button"
                  className="product-detail-page__qty-btn"
                  onClick={() => bumpQuantity(1)}
                  disabled={!dealerCanAdd}
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>
              {salesRestricted ? (
                <RestrictedItemBadge />
              ) : (
                <button
                  type="button"
                  className={`btn btn-primary product-detail-page__add-cart ${addedFlash ? 'product-detail-page__add-cart--added' : ''}`}
                  onClick={handleAddToCart}
                  disabled={!dealerCanAdd}
                >
                  <ShoppingCart size={18} />
                  {addedFlash ? 'Added to cart' : 'Add to cart'}
                </button>
              )}
              {cartQty > 0 && !salesRestricted && (
                <button
                  type="button"
                  className="product-detail-page__view-cart"
                  onClick={() => navigate(ordersPath)}
                >
                  View cart ({cartQty})
                </button>
              )}
              {dealerStock.gate && !dealerCanAdd && !salesRestricted && (
                <p className="product-detail-page__stock-gate">{DEALER_ORDER_UNAVAILABLE_MESSAGE}</p>
              )}
              {dealerInboundOnly && !salesRestricted && (
                <p className="product-detail-page__stock-gate product-detail-page__stock-gate--scheduled">
                  {DEALER_ORDER_SCHEDULED_MESSAGE}
                </p>
              )}
            </div>
            {salesRestricted && <RestrictedItemWhyBox />}
            </>
          )}

          {showAuditedStock && (
            <ProductOpenNcTile
              product={product}
              categories={spareClassificationCategories}
              ncDoc={ncDoc}
              existingLocations={ncExistingLocations}
              canAdd={canEditCochin}
              actorUid={user?.uid ?? ''}
              actorName={user?.displayName}
              onNcChange={setNcDoc}
              onOpenNcTab={scrollToNcSection}
            />
          )}

          {detail?.description && (
            <div className="product-detail-page__section">
              <h2>About this product</h2>
              <p className="product-detail-page__description">{detail.description}</p>
            </div>
          )}

          {specRows.length > 0 && (
            <div className="product-detail-page__section">
              <h2>Product details</h2>
              <dl className="product-detail-page__specs">
                {specRows.map(row => (
                  <div key={row.label} className="product-detail-page__spec-row">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {showWarehouseStock && warehousesWithStock.length > 0 && (
            <div className="product-detail-page__section">
              <h2>Availability by warehouse</h2>
              <ul className="product-detail-page__warehouses">
                {warehousesWithStock.map(w => (
                  <li key={w.warehouseId}>
                    <span>{w.warehouseName}</span>
                    <strong>
                      {w.stock} {product.unit}
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {variant !== 'public' && product && (
            <div className="product-detail-page__tabbed-area">
            {showAuditedStock && !isSpareDetail && expectsPackageInfo && (
              <ProductPackageInfo
                product={product}
                packageInfo={product.packageInfo}
                canEdit={canEditProductDetails}
                onPackageInfoChange={info => {
                  setProduct(prev => (prev ? { ...prev, packageInfo: info } : prev));
                }}
              />
            )}
            <ProductDetailTabs
              product={product}
              activeTab={detailTab}
              onActiveTabChange={handleDetailTabChange}
              visibleTabs={
                visibleTabs
                ?? (
                  user?.role === 'dealer' || user?.role === 'dealer_staff'
                    ? DEALER_PRODUCT_DETAIL_TABS
                    : undefined
                )
              }
              showSpareTab={showLinksSection && (isCategorizedProduct || isSpareItem)}
              showAuditTab={showAuditedStock}
              showNcTab={showAuditedStock}
              ncCategories={spareClassificationCategories}
              canEditNc={canEditCochin}
              canWipeNc={canSuperAdminWrite(user)}
              ncActorUid={user?.uid ?? ''}
              ncActorName={user?.displayName}
              ncExistingLocations={ncExistingLocations}
              onNcChange={setNcDoc}
              ncFocusLineId={ncFocusLineId}
              relatedItems={relatedItems}
              relatedKind={relatedKind}
              relatedLoading={relatedLoading}
              linkError={linkError}
              manageSpareLinks={manageSpareLinks}
              showStockQuantity={showStockQuantity}
              showCartActions={showCartActions}
              isCartable={isCartable}
              productsBasePath={productsBasePath ?? backPath}
              sparesBasePath={sparesBasePath ?? `${backPath}/spare`}
              onOpenLinkEditor={() => void openLinkEditor()}
              onUnlinkRelated={manageSpareLinks ? item => void handleUnlinkRelated(item) : undefined}
              unlinkingId={unlinkingId}
              relatedLinkState={relatedLinkState}
              livePhysicalQty={livePhysicalQty}
              canEditProductDetails={canEditProductDetails}
              canWriteMedia={canWriteMedia}
              mediaActorUid={mediaActorUid}
              mediaActorName={mediaActorName}
              onAuditSnapshotChange={snapshot => {
                setProduct(prev => (prev ? { ...prev, auditSnapshot: snapshot } : prev));
              }}
              approvalDocument={approvalDocument}
            />
            </div>
          )}
        </section>
      </div>

      {editorOpen && product && (
        <SpareLinkEditor
          mode={isCategorizedProduct ? 'product' : 'spare'}
          itemName={product.name}
          pool={editorPool}
          selectedIds={relatedItems.map(item => item.id)}
          saving={editorSaving}
          onClose={() => setEditorOpen(false)}
          onSave={handleSaveLinks}
        />
      )}

      {printLabelFields && product && (
        <BinLabelPrintDialog
          fields={printLabelFields}
          layoutId={isCategorizedProduct ? 'catalog-product' : 'genuine-spare-product'}
          productId={product.id}
          onClose={() => setPrintLabelFields(null)}
        />
      )}

      {whatsappShareOpen && product && (
        <ProductWhatsAppShareDialog
          product={
            displayedMrp != null
              ? { ...product, mrpOverride: displayedMrp }
              : product
          }
          imageUrl={currentGalleryUrl?.trim() || product.imageUrl || null}
          imageIndex={activeGalleryIndex}
          imageCount={Math.max(1, productImageCount)}
          mrpOnly={isDealerPortal}
          stampingLabels={stampingChipLines.map(line => line.label)}
          onClose={() => setWhatsappShareOpen(false)}
        />
      )}

      {brochurePreviewOpen && brochureFile && createPortal(
        <div
          className="product-brochure-popup"
          role="dialog"
          aria-modal="true"
          aria-label="Brochure"
        >
          <div className="product-brochure-popup__frame">
            <img
              className="product-brochure-popup__image"
              src={brochureFile.url}
              alt=""
            />
            <button
              type="button"
              className="product-brochure-popup__btn product-brochure-popup__btn--close"
              aria-label="Close brochure"
              onClick={() => setBrochurePreviewOpen(false)}
            >
              <X size={18} strokeWidth={2.6} aria-hidden />
            </button>
            <button
              type="button"
              className="product-brochure-popup__btn product-brochure-popup__btn--share"
              aria-label="Share brochure"
              title="Share brochure"
              disabled={sharingMedia}
              onClick={() => void handleShareBrochure()}
            >
              <Share2 size={16} strokeWidth={2.6} aria-hidden />
            </button>
          </div>
        </div>,
        document.body,
      )}

      <ProductSalesRestrictionSheet
        open={restrictionSheetOpen && Boolean(product)}
        productName={product?.name ?? ''}
        selectedStates={product?.restrictedSalesStates ?? []}
        saving={restrictionUpdating}
        onClose={() => {
          if (!restrictionUpdating) setRestrictionSheetOpen(false);
        }}
        onSave={states => void handleSaveRestrictedSalesStates(states)}
      />

    </div>
  );
};
