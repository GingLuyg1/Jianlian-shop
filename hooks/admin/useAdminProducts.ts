"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  getProduct,
  isCategoryEnabled,
  listCategories,
  listProducts,
  setCategoryStatus,
  setProductStatus,
  updateCategory,
  updateProduct,
  type AdminCategory,
  type AdminProduct,
  type AdminProductSku,
  type CategoryPayload,
  type ProductPayload,
  type ProductStatus,
} from "@/lib/supabase/admin-catalog";
import {
  parseAdminCatalogOperationFilters,
  serializeAdminCatalogFilterState,
  type AdminCatalogDeliveryFilter,
  type AdminCatalogFulfillmentHealth,
  type AdminCatalogInventoryVerification,
  type AdminCatalogProductType,
  type AdminCatalogSkuStatus,
  type AdminCatalogStockLevel,
  type AdminCatalogSupplierBinding,
  type AdminCatalogSupplierStock,
} from "@/lib/products/admin-catalog-operations.mjs";
import {
  EXTENDED_DELIVERY_LABELS,
  DEFAULT_PRODUCT_PAGE_SIZE,
  emptyCategoryForm,
  emptyProductForm,
  getEnabledChildren,
  getErrorText,
  getLeafCategoryIds,
  hasChildren,
  isCategoryDirty,
  isIntegerText,
  isProductDirty,
  isValidImagePath,
  NON_PRODUCT_CATEGORY_SLUGS,
  parseNumber,
  productStatusLabel,
  SLUG_PATTERN,
  sortCategories,
  toBaseDeliveryType,
  toCategoryForm,
  toProductForm,
  withDeliveryModeMetadata,
  type CategoryFormState,
  type ConfirmAction,
  type ExtendedDeliveryMode,
  type FieldErrors,
  type ProductFormState,
  type ProductSortBy,
} from "@/components/admin/products/admin-products-helpers";

export function useAdminProducts() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const initialFilters = useRef(parseAdminCatalogOperationFilters(searchParams).filters).current;
  const activeView = searchParams.get("view") === "categories" ? "categories" : "products";
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [productCount, setProductCount] = useState(0);
  const [productSearch, setProductSearch] = useState(initialFilters.search);
  const [debouncedSearch, setDebouncedSearch] = useState(initialFilters.search);
  const [primaryFilter, setPrimaryFilter] = useState(searchParams.get("primaryCategory") || "all");
  const [secondaryFilter, setSecondaryFilter] = useState(searchParams.get("secondaryCategory") || "all");
  const [productStatusFilter, setProductStatusFilter] = useState<ProductStatus | "all">(initialFilters.productStatus);
  const [deliveryFilter, setDeliveryFilter] = useState<AdminCatalogDeliveryFilter>(initialFilters.deliveryType);
  const [productTypeFilter, setProductTypeFilter] = useState<AdminCatalogProductType>(initialFilters.productType);
  const [skuStatusFilter, setSkuStatusFilter] = useState<AdminCatalogSkuStatus>(initialFilters.skuStatus);
  const [stockFilter, setStockFilter] = useState<AdminCatalogStockLevel>(initialFilters.stockLevel);
  const [supplierBindingFilter, setSupplierBindingFilter] = useState<AdminCatalogSupplierBinding>(initialFilters.supplierBinding);
  const [supplierStockFilter, setSupplierStockFilter] = useState<AdminCatalogSupplierStock>(initialFilters.supplierStock);
  const [inventoryVerificationFilter, setInventoryVerificationFilter] = useState<AdminCatalogInventoryVerification>(initialFilters.inventoryVerification);
  const [fulfillmentHealthFilter, setFulfillmentHealthFilter] = useState<AdminCatalogFulfillmentHealth>(initialFilters.fulfillmentHealth);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(
    initialFilters.skuStatus !== "any"
      || initialFilters.supplierBinding !== "all"
      || initialFilters.supplierStock !== "all"
      || initialFilters.inventoryVerification !== "all"
      || initialFilters.fulfillmentHealth !== "all"
  );
  const [sortBy, setSortBy] = useState<ProductSortBy>(initialFilters.sortBy);
  const [productPageSize, setProductPageSize] = useState(initialFilters.pageSize);
  const [productPage, setProductPage] = useState(initialFilters.page);
  const [isProductLoading, setIsProductLoading] = useState(false);
  const [isCategoryLoading, setIsCategoryLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [productListError, setProductListError] = useState("");
  const [productForm, setProductForm] = useState<ProductFormState | null>(null);
  const [productInitialForm, setProductInitialForm] = useState<ProductFormState | null>(null);
  const [categoryForm, setCategoryForm] = useState<CategoryFormState | null>(null);
  const [categoryInitialForm, setCategoryInitialForm] = useState<CategoryFormState | null>(null);
  const [productErrors, setProductErrors] = useState<FieldErrors>({});
  const [productSubmitError, setProductSubmitError] = useState("");
  const [skuEditsDirty, setSkuEditsDirty] = useState(false);
  const [bindingProduct, setBindingProduct] = useState<AdminProduct | null>(null);
  const [bindingSku, setBindingSku] = useState<AdminProductSku | null>(null);
  const [skuRefreshKey, setSkuRefreshKey] = useState(0);
  const [categoryErrors, setCategoryErrors] = useState<FieldErrors>({});
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const productReadRequestRef = useRef(0);
  const productListRequestRef = useRef(0);
  const lastReplacedProductsQueryRef = useRef<string | null>(null);
  const lastExternalProductsParamsRef = useRef(searchParams.toString());
  const setMessage = (message: string) => {
    if (message) toast.success(message);
  };

  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const enabledRoots = useMemo(
    () =>
      categories
        .filter(
          (category) =>
            category.level === 1 &&
            isCategoryEnabled(category) &&
            !NON_PRODUCT_CATEGORY_SLUGS.has(String(category.slug || "").trim().toLowerCase())
        )
        .sort(sortCategories),
    [categories]
  );
  const filterSecondaries = useMemo(() => {
    if (primaryFilter === "all") return [];
    return getEnabledChildren(categories, primaryFilter);
  }, [categories, primaryFilter]);
  const productCategoryIds = useMemo(() => {
    if (secondaryFilter !== "all") return [secondaryFilter];
    if (primaryFilter !== "all") {
      return getLeafCategoryIds(categories, primaryFilter);
    }
    return undefined;
  }, [categories, primaryFilter, secondaryFilter]);
  const totalProductPages = Math.max(1, Math.ceil(productCount / productPageSize));
  const hasProductFilters = Boolean(
    productSearch.trim() ||
    primaryFilter !== "all" ||
    secondaryFilter !== "all" ||
    productStatusFilter !== "all" ||
    deliveryFilter !== "all" ||
    productTypeFilter !== "all" ||
    skuStatusFilter !== "any" ||
    stockFilter !== "all" ||
    supplierBindingFilter !== "all" ||
    supplierStockFilter !== "all" ||
    inventoryVerificationFilter !== "all" ||
    fulfillmentHealthFilter !== "all"
  );
  const activeProductFilters = useMemo(() => [
    debouncedSearch ? `搜索：${debouncedSearch}` : "",
    primaryFilter !== "all" ? "一级分类" : "",
    secondaryFilter !== "all" ? "二级分类" : "",
    productTypeFilter === "multi_sku" ? "多商品规格" : productTypeFilter === "single_product" ? "普通商品" : "",
    productStatusFilter !== "all" ? productStatusLabel[productStatusFilter] : "",
    deliveryFilter !== "all" ? (EXTENDED_DELIVERY_LABELS[deliveryFilter as ExtendedDeliveryMode] ?? deliveryFilter) : "",
    skuStatusFilter !== "any" ? ({ has_active_sku: "存在 Active 商品规格", all_draft: "商品规格全为 草稿", has_sold_out_sku: "存在售罄商品规格", no_active_sku: "无 Active 商品规格" } as const)[skuStatusFilter] : "",
    stockFilter === "zero_stock" ? "零库存" : stockFilter === "low_stock" ? "低库存" : stockFilter === "in_stock" ? "有库存" : "",
    supplierBindingFilter === "supplier_bound" ? "供应商已绑定" : supplierBindingFilter === "supplier_unbound" ? "存在未绑定" : "",
    supplierStockFilter !== "all" ? `供应商库存：${({ unknown: "未同步", fresh: "正常", stale: "陈旧", error: "错误" } as const)[supplierStockFilter]}` : "",
    inventoryVerificationFilter === "requires_verification" ? "待验证" : inventoryVerificationFilter === "no_verification_flag" ? "无待验证标记" : "",
    fulfillmentHealthFilter !== "all" ? `履约健康：${({ ready: "Ready", blocked: "Blocked", attention: "Attention", no_source: "No Source" } as const)[fulfillmentHealthFilter]}` : "",
  ].filter(Boolean), [debouncedSearch, deliveryFilter, fulfillmentHealthFilter, inventoryVerificationFilter, primaryFilter, productStatusFilter, productTypeFilter, secondaryFilter, skuStatusFilter, stockFilter, supplierBindingFilter, supplierStockFilter]);
  const isRefreshing = isProductLoading || isCategoryLoading;
  const productDirty = useMemo(
    () => (productForm ? skuEditsDirty || isProductDirty(productForm, productInitialForm) : false),
    [productForm, productInitialForm, skuEditsDirty]
  );
  const categoryDirty = useMemo(
    () => (categoryForm ? isCategoryDirty(categoryForm, categoryInitialForm) : false),
    [categoryForm, categoryInitialForm]
  );

  const loadCategories = useCallback(async () => {
    setIsCategoryLoading(true);
    setError("");
    try {
      const rows = await listCategories();
      setCategories(rows);
    } catch (loadError) {
      setError(getErrorText(loadError, "分类列表读取失败"));
    } finally {
      setIsCategoryLoading(false);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    const requestSequence = ++productListRequestRef.current;
    setIsProductLoading(true);
    setProductListError("");
    try {
      const result = await listProducts({
        search: debouncedSearch,
        categoryId: productCategoryIds && productCategoryIds.length === 1 ? productCategoryIds[0] : "all",
        categoryIds: productCategoryIds && productCategoryIds.length > 1 ? productCategoryIds : undefined,
        status: productStatusFilter,
        deliveryType: deliveryFilter,
        productType: productTypeFilter,
        skuStatus: skuStatusFilter,
        stockLevel: stockFilter,
        supplierBinding: supplierBindingFilter,
        supplierStock: supplierStockFilter,
        inventoryVerification: inventoryVerificationFilter,
        fulfillmentHealth: fulfillmentHealthFilter,
        sortBy,
        page: productPage,
        pageSize: productPageSize,
      });
      if (productListRequestRef.current !== requestSequence) return;
      setProducts(result.products);
      setProductCount(result.count);
    } catch (loadError) {
      if (productListRequestRef.current !== requestSequence) return;
      setProductListError(getErrorText(loadError, "商品列表读取失败"));
    } finally {
      if (productListRequestRef.current === requestSequence) setIsProductLoading(false);
    }
  }, [debouncedSearch, deliveryFilter, fulfillmentHealthFilter, inventoryVerificationFilter, productCategoryIds, productPage, productPageSize, productStatusFilter, productTypeFilter, skuStatusFilter, sortBy, stockFilter, supplierBindingFilter, supplierStockFilter]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (productSearch === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(productSearch);
      setProductPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, productSearch]);

  useEffect(() => {
    const params = serializeAdminCatalogFilterState({
      view: activeView,
      search: debouncedSearch,
      primaryCategory: primaryFilter,
      secondaryCategory: secondaryFilter,
      productType: productTypeFilter,
      productStatus: productStatusFilter,
      deliveryType: deliveryFilter,
      skuStatus: skuStatusFilter,
      stockLevel: stockFilter,
      supplierBinding: supplierBindingFilter,
      supplierStock: supplierStockFilter,
      inventoryVerification: inventoryVerificationFilter,
      fulfillmentHealth: fulfillmentHealthFilter,
      sortBy,
      page: productPage,
      pageSize: productPageSize,
    });
    const next = params.toString();
    if (next !== searchParams.toString()) {
      lastReplacedProductsQueryRef.current = next;
      router.replace(`${pathname}${next ? `?${next}` : ""}`, { scroll: false });
    }
  }, [activeView, debouncedSearch, deliveryFilter, fulfillmentHealthFilter, inventoryVerificationFilter, pathname, primaryFilter, productPage, productPageSize, productStatusFilter, productTypeFilter, router, searchParams, secondaryFilter, skuStatusFilter, sortBy, stockFilter, supplierBindingFilter, supplierStockFilter]);

  useEffect(() => {
    const incoming = searchParams.toString();
    if (incoming === lastExternalProductsParamsRef.current || incoming === lastReplacedProductsQueryRef.current) {
      return;
    }
    lastExternalProductsParamsRef.current = incoming;
    const nextSearch = searchParams.get("search") ?? searchParams.get("productId");
    if (nextSearch !== null) {
      setProductSearch(nextSearch);
      setDebouncedSearch(nextSearch);
      setProductPage(1);
    }
    const nextStock = searchParams.get("stockLevel");
    if (nextStock) {
      const normalizedStock = nextStock === "low" ? "low_stock" : nextStock;
      setStockFilter(normalizedStock as AdminCatalogStockLevel);
      setProductPage(1);
    }
    const nextStatus = searchParams.get("status") ?? searchParams.get("productStatus");
    if (nextStatus) {
      setProductStatusFilter(nextStatus as ProductStatus | "all");
      setProductPage(1);
    }
  }, [searchParams]);

  useEffect(() => {
    const shouldBlock = productDirty || categoryDirty || isSaving;
    if (!shouldBlock) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [categoryDirty, isSaving, productDirty]);

  function clearNotice() {
    setError("");
  }

  function openNewProduct() {
    setSkuEditsDirty(false);
    clearNotice();
    setProductErrors({});
    setProductSubmitError("");
    const form = emptyProductForm();
    setProductInitialForm(form);
    setProductForm(form);
  }

  async function openEditProduct(product: AdminProduct) {
    setSkuEditsDirty(false);
    clearNotice();
    setProductErrors({});
    setProductSubmitError("");
    const form = toProductForm(product, categoryMap, categories);
    setProductInitialForm(form);
    setProductForm(form);

    const requestSequence = ++productReadRequestRef.current;
    try {
      const latestProduct = await getProduct(product.id);
      if (productReadRequestRef.current !== requestSequence) return;
      const latestForm = toProductForm(latestProduct, categoryMap, categories);
      setProductInitialForm(latestForm);
      setProductForm((current) => {
        if (!current || current.id !== latestProduct.id) return current;
        // Preserve edits if the user has already started modifying fields while detail was loading
        if (isProductDirty(current, form)) {
          return { ...current, metadata_base: latestForm.metadata_base };
        }
        return latestForm;
      });
      mergeSavedProductIntoList(latestProduct);
    } catch (readError) {
      if (productReadRequestRef.current !== requestSequence) return;
      setProductSubmitError(getErrorText(readError, "商品读取失败，请稍后重试"));
    }
  }

  function openCopyProduct(product: AdminProduct) {
    clearNotice();
    setProductErrors({});
    setProductSubmitError("");
    const form = toProductForm(product, categoryMap, categories);
    const nextForm: ProductFormState = {
      ...form,
      id: undefined,
      name: `${form.name} 副本`,
      slug: `${form.slug}-copy`,
      status: "draft",
      original_price: "",
    };
    setProductInitialForm(emptyProductForm());
    setProductForm(nextForm);
  }

  function requestCloseProduct() {
    if (!productForm || isSaving) return;
    if (productDirty) {
      setConfirmAction({ type: "close-product" });
      return;
    }
    closeProductDialog();
  }

  function closeProductDialog() {
    setSkuEditsDirty(false);
    productReadRequestRef.current += 1;
    setProductForm(null);
    setProductInitialForm(null);
    setProductErrors({});
    setProductSubmitError("");
    setError("");
  }

  function closeProductDialogAfterSave() {
    setSkuEditsDirty(false);
    productReadRequestRef.current += 1;
    setProductForm(null);
    setProductInitialForm(null);
    setProductErrors({});
    setProductSubmitError("");
    setConfirmAction(null);
    setError("");
  }

  function mergeSavedProductIntoList(savedProduct: AdminProduct) {
    setProducts((current) => {
      const index = current.findIndex((product) => product.id === savedProduct.id);
      if (index === -1) return current;
      const existing = current[index];
      const next = [...current];
      next[index] = {
        ...savedProduct,
        effective_delivery_mode: savedProduct.effective_delivery_mode ?? existing.effective_delivery_mode ?? null,
        operational_summary: savedProduct.operational_summary ?? (
          existing.operational_summary
            ? { ...existing.operational_summary, effective_stock: savedProduct.stock }
            : null
        ),
      };
      return next;
    });
  }

  function openNewCategory() {
    clearNotice();
    setCategoryErrors({});
    const form = emptyCategoryForm();
    setCategoryInitialForm(form);
    setCategoryForm(form);
  }

  function openEditCategory(category: AdminCategory) {
    clearNotice();
    setCategoryErrors({});
    const form = toCategoryForm(category);
    setCategoryInitialForm(form);
    setCategoryForm(form);
  }

  function requestCloseCategory() {
    if (!categoryForm || isSaving) return;
    if (categoryDirty) {
      setConfirmAction({ type: "close-category" });
      return;
    }
    closeCategoryDialog();
  }

  function closeCategoryDialog() {
    setCategoryForm(null);
    setCategoryInitialForm(null);
    setCategoryErrors({});
    setError("");
  }

  function resolveProductCategoryId(form: ProductFormState) {
    const secondaries = form.primaryCategoryId ? getEnabledChildren(categories, form.primaryCategoryId) : [];
    return secondaries.length === 0 ? form.primaryCategoryId : form.category_id;
  }

  function validateProductForm(form: ProductFormState) {
    const nextErrors: FieldErrors = {};
    const name = form.name.trim();
    const slug = form.slug.trim();
    const price = Number(form.price);
    const originalPrice = form.original_price.trim() ? Number(form.original_price) : null;
    const stock = Number(form.stock);
    const sortOrder = Number(form.sort_order);
    const primary = categoryMap.get(form.primaryCategoryId);
    const resolvedCategoryId = resolveProductCategoryId(form);
    const category = resolvedCategoryId ? categoryMap.get(resolvedCategoryId) : null;
    const secondaries = form.primaryCategoryId ? getEnabledChildren(categories, form.primaryCategoryId) : [];

    if (!name) nextErrors.name = "商品名称必填";
    if (!slug) nextErrors.slug = "slug 必填";
    else if (!SLUG_PATTERN.test(slug)) nextErrors.slug = "只允许小写字母、数字和短横线";
    if (!form.primaryCategoryId) nextErrors.primaryCategoryId = "请选择一级分类";
    if (form.primaryCategoryId && secondaries.length > 0 && !form.category_id) {
      nextErrors.category_id = "请选择二级分类";
    }
    if (!category && form.primaryCategoryId) {
      nextErrors.category_id = "请选择有效分类";
    }
    if (category && primary && category.level === 2 && category.parent_id !== primary.id) {
      nextErrors.category_id = "二级分类必须属于已选择的一级分类";
    }
    if (category && !isCategoryEnabled(category)) {
      nextErrors.category_id = "请选择启用状态的分类";
    }
    if (category && hasChildren(categories, category.id)) {
      nextErrors.category_id = "商品只能绑定没有子分类的末级分类";
    }
    if (!form.price.trim() || !Number.isFinite(price) || price < 0) {
      nextErrors.price = "售价必填，且不得小于 0";
    }
    if (
      !form.id &&
      form.original_price.trim() &&
      (!Number.isFinite(originalPrice) || originalPrice === null || originalPrice < price)
    ) {
      nextErrors.original_price = "原价不得小于售价";
    }
    if (!isIntegerText(form.stock) || !Number.isFinite(stock) || stock < 0) {
      nextErrors.stock = "库存必须为大于等于 0 的整数";
    }
    if (!isIntegerText(form.sort_order) || !Number.isFinite(sortOrder)) {
      nextErrors.sort_order = "排序必须为整数";
    }
    if (!isValidImagePath(form.image_url)) {
      nextErrors.image_url = "请输入合法 URL 或 /assets/... 静态资源路径";
    }

    return nextErrors;
  }

  function buildProductPayload(): ProductPayload | null {
    if (!productForm) return null;
    const nextErrors = validateProductForm(productForm);
    setProductErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return null;
    const metadata =
      productForm.metadata_base && typeof productForm.metadata_base === "object" && !Array.isArray(productForm.metadata_base)
        ? { ...productForm.metadata_base }
        : {};
    const note = productForm.metadata_note.trim();
    if (note) metadata.note = note;
    else delete metadata.note;

    const cleanSub = productForm.subcategory.trim();
    if (cleanSub) metadata.subcategory = cleanSub;
    else delete metadata.subcategory;

    const cleanShort = productForm.short_description.trim();
    const composedShortDescription = cleanSub
      ? `【${cleanSub}】${cleanShort ? ` ${cleanShort}` : ""}`
      : cleanShort || null;

    return {
      name: productForm.name.trim(),
      slug: productForm.slug.trim(),
      category_id: resolveProductCategoryId(productForm),
      short_description: composedShortDescription,
      description: productForm.description.trim() || null,
      image_url: productForm.image_url.trim() || null,
      price: parseNumber(productForm.price),
      original_price: productForm.original_price.trim()
        ? parseNumber(productForm.original_price)
        : null,
      stock: parseNumber(productForm.stock),
      delivery_type: toBaseDeliveryType(productForm.delivery_mode || productForm.delivery_type),
      status: productForm.status,
      sort_order: parseNumber(productForm.sort_order),
      metadata: withDeliveryModeMetadata(metadata, productForm.delivery_mode || productForm.delivery_type),
    };
  }

  async function handleProductSubmit(event: FormEvent<HTMLFormElement>, saveSkus?: (product: AdminProduct) => Promise<void>) {
    event.preventDefault();
    clearNotice();
    setProductSubmitError("");
    if (!productForm || isSaving) return;
    if (!isProductDirty(productForm, productInitialForm) && !saveSkus) {
      setMessage("没有需要保存的修改");
      return;
    }

    const payload = buildProductPayload();
    if (!payload) return;

    const editingProductId = productForm.id?.trim();
    if (editingProductId && editingProductId !== productInitialForm?.id) {
      toast.error("商品保存失败，当前编辑商品已变化，请重新打开后再保存");
      return;
    }

    setIsSaving(true);
    let writtenProduct: AdminProduct | null = null;
    try {
      const { original_price: preservedOriginalPrice, ...updatePayload } = payload;
      void preservedOriginalPrice;
      // SKU routes own summary fields; never write unsaved row previews to products.
      const { price: previewPrice, stock: previewStock, ...basePayload } = updatePayload;
      void previewPrice; void previewStock;
      let savedProduct = editingProductId
        ? await updateProduct(editingProductId, saveSkus ? basePayload : updatePayload)
        : await createProduct(payload);
      writtenProduct = savedProduct;
      if (saveSkus) {
        await saveSkus(savedProduct);
        savedProduct = await getProduct(savedProduct.id);
      }
      const savedForm = toProductForm(savedProduct, categoryMap, categories);
      productListRequestRef.current += 1;
      mergeSavedProductIntoList(savedProduct);
      setProductInitialForm(savedForm);
      setProductForm(savedForm);
      setProductErrors({});
      setMessage(editingProductId ? "\u5546\u54c1\u66f4\u65b0\u6210\u529f" : "\u5546\u54c1\u521b\u5efa\u6210\u529f");
      closeProductDialogAfterSave();
      void loadProducts();
      void loadCategories();
    } catch (saveError) {
      const text = getErrorText(saveError, "商品保存失败");
      if (text.toLowerCase().includes("duplicate") || text.includes("slug")) {
        setProductErrors((current) => ({
          ...current,
          slug: "该商品标识已存在，请更换 slug",
        }));
      }
      if (!editingProductId && writtenProduct) {
        const savedForm = toProductForm(writtenProduct, categoryMap, categories);
        mergeSavedProductIntoList(writtenProduct);
        setProductInitialForm(savedForm);
        setProductForm(savedForm);
      }
      setProductSubmitError(text);
      toast.error(text);
    } finally {
      setIsSaving(false);
    }
  }

  function validateCategoryForm(form: CategoryFormState) {
    const nextErrors: FieldErrors = {};
    const name = form.name.trim();
    const slug = form.slug.trim();
    const parent = form.parent_id ? categoryMap.get(form.parent_id) : null;

    if (!name) nextErrors.name = "分类名称必填";
    if (!slug) nextErrors.slug = "slug 必填";
    else if (!SLUG_PATTERN.test(slug)) nextErrors.slug = "只允许小写字母、数字和短横线";
    if (form.level === "2" && !form.parent_id) {
      nextErrors.parent_id = "二级分类必须选择所属一级分类";
    }
    if (form.level === "2" && parent?.level !== 1) {
      nextErrors.parent_id = "父级分类必须是真实一级分类";
    }
    if (form.id && form.parent_id === form.id) {
      nextErrors.parent_id = "分类不能把自己设置为父分类";
    }
    if (!isIntegerText(form.sort_order)) nextErrors.sort_order = "排序必须为整数";
    return nextErrors;
  }

  function buildCategoryPayload(): CategoryPayload | null {
    if (!categoryForm) return null;
    const nextErrors = validateCategoryForm(categoryForm);
    setCategoryErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return null;

    const cleanSubs = Array.from(new Set(categoryForm.subcategories.map((s) => s.trim()).filter(Boolean)));
    const nextMetadata: Record<string, unknown> = {
      ...(categoryForm.rawMetadata ?? {}),
      subcategories: cleanSubs.map((name, idx) => ({
        name,
        slug: name,
        sort_order: (idx + 1) * 10,
      })),
    };

    return {
      parent_id: categoryForm.level === "1" ? null : categoryForm.parent_id,
      level: Number(categoryForm.level) as 1 | 2,
      name: categoryForm.name.trim(),
      slug: categoryForm.slug.trim(),
      icon: categoryForm.icon.trim() || null,
      description: categoryForm.description.trim() || null,
      sort_order: parseNumber(categoryForm.sort_order),
      is_active: categoryForm.is_active,
      ...(categoryForm.level === "2" ? { metadata: nextMetadata } : {}),
    };
  }

  async function handleCategorySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearNotice();
    const payload = buildCategoryPayload();
    if (!payload || !categoryForm) return;
    if (!isCategoryDirty(categoryForm, categoryInitialForm)) {
      setMessage("没有需要保存的修改");
      return;
    }

    setIsSaving(true);
    try {
      let savedCategory: AdminCategory;
      if (categoryForm.id) {
        savedCategory = await updateCategory(categoryForm.id, payload);
        setMessage("分类更新成功");
      } else {
        savedCategory = await createCategory(payload);
        setMessage("分类创建成功");
      }
      const savedForm = toCategoryForm(savedCategory);
      setCategoryInitialForm(savedForm);
      setCategoryForm(savedForm);
      setCategoryErrors({});
      closeCategoryDialog();
      await loadCategories();
    } catch (saveError) {
      const text = getErrorText(saveError, "分类保存失败");
      if (text.toLowerCase().includes("duplicate") || text.includes("slug")) {
        setCategoryErrors((current) => ({
          ...current,
          slug: "该分类标识已存在，请更换 slug",
        }));
      }
      toast.error(text);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleProductStatus(id: string, status: ProductStatus) {
    clearNotice();
    productListRequestRef.current += 1;
    setIsProductLoading(true);
    try {
      const savedProduct = await setProductStatus(id, status);
      mergeSavedProductIntoList(savedProduct);
      setMessage("商品状态已更新");
    } catch (statusError) {
      toast.error(getErrorText(statusError, "商品状态更新失败"));
    } finally {
      setIsProductLoading(false);
    }
  }

  async function handleSupplierStockSync(product: AdminProduct) {
    try {
      const response = await fetch(`/api/admin/suppliers/daju/stock/${encodeURIComponent(product.id)}`, { method: "POST" });
      const payload = await response.json().catch(() => ({})) as { error?: string; result?: { stock?: number } };
      if (!response.ok) throw new Error(payload.error || "供应商库存同步失败");
      toast.success(`库存同步完成${typeof payload.result?.stock === "number" ? `：${payload.result.stock}` : ""}`);
      await loadProducts();
    } catch (syncError) {
      toast.error(getErrorText(syncError, "供应商库存同步失败；已保留最后一次成功库存"));
    }
  }

  async function performDeleteProduct(id: string) {
    clearNotice();
    setIsProductLoading(true);
    try {
      await deleteProduct(id);
      setMessage("商品已删除");
      await loadProducts();
    } catch (deleteError) {
      toast.error(getErrorText(deleteError, "商品删除失败"));
    } finally {
      setIsProductLoading(false);
    }
  }

  async function handleToggleCategory(category: AdminCategory) {
    clearNotice();
    setIsCategoryLoading(true);
    try {
      await setCategoryStatus(category, !isCategoryEnabled(category));
      setMessage("分类状态已更新");
      await loadCategories();
    } catch (statusError) {
      toast.error(getErrorText(statusError, "分类状态更新失败"));
    } finally {
      setIsCategoryLoading(false);
    }
  }

  async function performDeleteCategory(category: AdminCategory) {
    if (hasChildren(categories, category.id)) {
      toast.error("该分类下还有子分类，请先删除或调整子分类");
      return;
    }
    if (products.some((product) => product.category_id === category.id)) {
      toast.error("该分类已关联当前列表商品，不能直接删除");
      return;
    }

    clearNotice();
    setIsCategoryLoading(true);
    try {
      await deleteCategory(category.id);
      setMessage("分类已删除");
      await loadCategories();
    } catch (deleteError) {
      toast.error(getErrorText(deleteError, "分类删除失败"));
    } finally {
      setIsCategoryLoading(false);
    }
  }

  function resetProductFilters() {
    setProductSearch("");
    setDebouncedSearch("");
    setPrimaryFilter("all");
    setSecondaryFilter("all");
    setProductStatusFilter("all");
    setDeliveryFilter("all");
    setProductTypeFilter("all");
    setSkuStatusFilter("any");
    setStockFilter("all");
    setSupplierBindingFilter("all");
    setSupplierStockFilter("all");
    setInventoryVerificationFilter("all");
    setFulfillmentHealthFilter("all");
    setSortBy("updated_at");
    setProductPageSize(DEFAULT_PRODUCT_PAGE_SIZE);
    setProductPage(1);
  }

  async function copyText(value: string, successText: string) {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      setMessage(successText);
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }

  async function handleConfirmAction() {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action.type === "close-product") closeProductDialog();
    if (action.type === "close-category") closeCategoryDialog();
    if (action.type === "delete-product") await performDeleteProduct(action.id);
    if (action.type === "delete-category") await performDeleteCategory(action.category);
  }



  return {
    activeView,
    categories,
    products,
    setProducts,
    productCount,
    productSearch,
    setProductSearch,
    primaryFilter,
    setPrimaryFilter,
    secondaryFilter,
    setSecondaryFilter,
    productStatusFilter,
    setProductStatusFilter,
    deliveryFilter,
    setDeliveryFilter,
    productTypeFilter,
    setProductTypeFilter,
    skuStatusFilter,
    setSkuStatusFilter,
    stockFilter,
    setStockFilter,
    supplierBindingFilter,
    setSupplierBindingFilter,
    supplierStockFilter,
    setSupplierStockFilter,
    inventoryVerificationFilter,
    setInventoryVerificationFilter,
    fulfillmentHealthFilter,
    setFulfillmentHealthFilter,
    moreFiltersOpen,
    setMoreFiltersOpen,
    sortBy,
    setSortBy,
    productPageSize,
    setProductPageSize,
    productPage,
    setProductPage,
    isProductLoading,
    isCategoryLoading,
    isSaving,
    error,
    productListError,
    productForm,
    setProductForm,
    setProductInitialForm,
    categoryForm,
    setCategoryForm,
    productDirty,
    categoryDirty,
    productErrors,
    setProductErrors,
    productSubmitError,
    setProductSubmitError,
    setSkuEditsDirty,
    bindingProduct,
    setBindingProduct,
    bindingSku,
    setBindingSku,
    skuRefreshKey,
    setSkuRefreshKey,
    categoryErrors,
    setCategoryErrors,
    confirmAction,
    setConfirmAction,
    categoryMap,
    enabledRoots,
    filterSecondaries,
    totalProductPages,
    hasProductFilters,
    activeProductFilters,
    isRefreshing,
    loadCategories,
    loadProducts,
    openNewProduct,
    openEditProduct,
    openCopyProduct,
    requestCloseProduct,
    closeProductDialog,
    openNewCategory,
    openEditCategory,
    requestCloseCategory,
    closeCategoryDialog,
    handleProductSubmit,
    handleCategorySubmit,
    handleProductStatus,
    handleSupplierStockSync,
    handleToggleCategory,
    resetProductFilters,
    copyText,
    handleConfirmAction,
    setMessage,
  };
}

export type AdminProductsState = ReturnType<typeof useAdminProducts>;
