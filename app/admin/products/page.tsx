"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { ChevronDown, ListFilter, Plus, RefreshCw, Sparkles } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { cn } from "@/lib/utils";
import {
  PRODUCT_PAGE_SIZE_OPTIONS,
  sortCategories,
} from "@/components/admin/products/admin-products-helpers";
import { AdminProductFilterBar } from "@/components/admin/products/AdminProductFilterBar";
import {
  CategoryTreeSkeleton,
  ProductTable,
  ProductTableSkeleton,
} from "@/components/admin/products/AdminProductTable";
import {
  CategoryFormDialog,
  CategoryTreeNode,
  NativeSelect,
  ProductFormDialog,
} from "@/components/admin/products/AdminProductDialogs";
import { AdminValueAddedServicesDialog } from "@/components/admin/products/AdminValueAddedServicesDialog";
import { useAdminProducts } from "@/hooks/admin/useAdminProducts";

const AdminSupplierBindingSheet = dynamic(
  () => import("@/components/admin/suppliers/AdminSupplierBindingSheet"),
  { ssr: false }
);

export default function AdminProductsPage() {
  const [addonsDialogOpen, setAddonsDialogOpen] = useState(false);
  const state = useAdminProducts();
  const {
    activeView,
    categories,
    products,
    setProducts,
    productCount,
    moreFiltersOpen,
    setMoreFiltersOpen,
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
    totalProductPages,
    hasProductFilters,
    isRefreshing,
    loadCategories,
    loadProducts,
    openNewProduct,
    openEditProduct,
    openCopyProduct,
    requestCloseProduct,
    openNewCategory,
    openEditCategory,
    requestCloseCategory,
    handleProductSubmit,
    handleCategorySubmit,
    handleProductStatus,
    handleSupplierStockSync,
    handleToggleCategory,
    resetProductFilters,
    copyText,
    handleConfirmAction,
  } = state;

  return (
    <AdminPageShell
      variant="v2"
      title={activeView === "products" ? "商品管理" : "分类管理"}
      className={activeView === "products" ? glass.workspace : undefined}
      description={
        activeView === "products"
          ? "管理商品信息、分类归属、价格、库存展示和交付方式。"
          : "管理商品分类层级、启用状态和排序。"
      }
      actions={(
        <>
          <Button
            variant="outline"
            size="sm"
            className={activeView === "products" ? glass.secondary : undefined}
            disabled={isRefreshing}
            onClick={() => {
              void loadCategories();
              void loadProducts();
            }}
          >
            <RefreshCw className={cn("mr-2 h-4 w-4", isRefreshing && "animate-spin")} />
            刷新
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={activeView === "products" ? glass.secondary : undefined}
            onClick={() => setAddonsDialogOpen(true)}
          >
            <Sparkles className="mr-2 h-4 w-4 text-amber-500" />
            增值服务
          </Button>
          <Button size="sm" className={activeView === "products" ? glass.primary : undefined} onClick={activeView === "products" ? openNewProduct : openNewCategory}>
            <Plus className="mr-2 h-4 w-4" />
            {activeView === "products" ? "新增商品" : "新增分类"}
          </Button>
        </>
      )}
    >

      {error && (
        <div role="alert"
          className={cn(
            "mb-2 shrink-0 rounded-xl border px-4 py-2 text-sm",
            activeView === "products" ? glass.error : "border-red-200 bg-red-50 text-red-700"
          )}
        >
          {error}
        </div>
      )}

      {activeView === "products" ? (
          <Card className={cn(glass.surface, glass.liquidTableShell, "flex min-h-0 flex-1 flex-col overflow-hidden")}>
            <CardHeader className="shrink-0 px-4 py-2.5">
              <div className="flex min-h-10 flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                <CardTitle className="text-base">商品列表</CardTitle>
                <div className={cn(glass.tableTools, glass.filters)}>
                  <span className={cn(glass.count, "self-start px-2.5 py-1 text-xs tabular-nums lg:self-center")}>当前结果 {productCount} 条</span>

                  <div className={glass.filterActions}>
                    <Button variant="outline" size="sm" onClick={resetProductFilters}>重置</Button>
                    <button
                      type="button"
                      className={glass.moreFilters}
                      aria-expanded={moreFiltersOpen}
                      aria-controls="product-advanced-filters"
                      onClick={() => setMoreFiltersOpen(current => !current)}
                    >
                      <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
                      更多筛选
                      <ChevronDown className={cn("h-3 w-3 transition-transform motion-reduce:transition-none", moreFiltersOpen && "rotate-180")} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-0 pt-0 md:overflow-hidden">
              <AdminProductFilterBar state={state} />

              {isProductLoading ? (
                <ProductTableSkeleton />
              ) : productListError ? (
                <div role="alert" className={cn(glass.error, "flex min-h-[180px] flex-1 flex-col items-center justify-center gap-3 rounded-xl border p-4 text-center")}>
                  <p className="text-sm">{productListError}</p>
                  <Button variant="outline" size="sm" className={glass.secondary} onClick={() => void loadProducts()}>
                    重新加载
                  </Button>
                </div>
              ) : (
                <ProductTable
                  categoryMap={categoryMap}
                  categories={categories}
                  products={products}
                  onCopy={openCopyProduct}
                  onDelete={(id) => setConfirmAction({ type: "delete-product", id })}
                  onEdit={openEditProduct}
                  onCopyText={copyText}
                  onStatusChange={handleProductStatus}
                  onSupplierBinding={setBindingProduct}
                  onSupplierStockSync={handleSupplierStockSync}
                  hasFilters={hasProductFilters}
                />
              )}

              <div className={cn(glass.pagination, "flex min-h-12 shrink-0 flex-col gap-2 border-t py-2 text-sm md:flex-row md:items-center md:justify-between")}>
                <span>
                  共 {productCount} 条，第 {productPage} / {totalProductPages} 页
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span>每页</span>
                  <NativeSelect
                    value={String(productPageSize)}
                    onChange={(value) => {
                      setProductPageSize(Number(value));
                      setProductPage(1);
                    }}
                    className="h-9 w-24"
                  >
                    {PRODUCT_PAGE_SIZE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={productPage <= 1}
                    onClick={() => setProductPage(Math.max(1, productPage - 1))}
                  >
                    上一页
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={productPage >= totalProductPages || products.length < productPageSize}
                    onClick={() => setProductPage(Math.min(totalProductPages, productPage + 1))}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
      ) : (
          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <CardHeader className="shrink-0 pb-3">
              <CardTitle className="text-base">分类树</CardTitle>
            </CardHeader>
            <CardContent className="min-h-0 w-full flex-1 overflow-auto">
              {isCategoryLoading ? (
                <CategoryTreeSkeleton />
              ) : enabledRoots.length === 0 ? (
                <AdminEmptyState title="暂无分类数据" description="新增一级分类后，可继续创建对应的子分类。" />
              ) : (
                <div className="space-y-3">
                  {categories
                    .filter((category) => category.level === 1)
                    .sort(sortCategories)
                    .map((category) => (
                      <CategoryTreeNode
                        key={category.id}
                        category={category}
                        categories={categories}
                        depth={0}
                        onDelete={(nextCategory) =>
                          setConfirmAction({ type: "delete-category", category: nextCategory })
                        }
                        onEdit={openEditCategory}
                        onToggleStatus={handleToggleCategory}
                      />
                    ))}
                </div>
              )}
            </CardContent>
          </Card>
      )}

      <ProductFormDialog
        product={productForm?.id ? products.find((item) => item.id === productForm.id) ?? null : null}
        skuRefreshKey={skuRefreshKey}
        onSkuDirty={() => setSkuEditsDirty(true)}
        categories={categories}
        errors={productErrors}
        form={productForm}
        isDirty={productDirty}
        isSaving={isSaving}
        onClose={requestCloseProduct}
        submitError={productSubmitError}
        onSubmit={handleProductSubmit}
        onUpdate={(form) => {
          setProductForm(form);
          if (Object.keys(productErrors).length > 0) setProductErrors({});
          if (productSubmitError) setProductSubmitError("");
        }}
        onSupplierBinding={(product, sku) => { setBindingProduct(product); setBindingSku(sku); }}
      />

      <AdminSupplierBindingSheet
        open={Boolean(bindingProduct)}
        product={bindingProduct}
        sku={bindingSku}
        onOpenChange={(open) => {
          if (!open) { setBindingProduct(null); setBindingSku(null); }
        }}
        onSaved={(saved) => {
          if (!bindingProduct) return;
          const boundId = bindingProduct.id;
          setProducts((current) => current.map((product) => product.id === boundId
            ? { ...product, metadata: saved.metadata ?? product.metadata, delivery_type: saved.delivery_type ?? "automatic", stock: saved.stock ?? product.stock }
            : product));
          if (saved.metadata && typeof saved.metadata === "object" && !Array.isArray(saved.metadata)) {
            setProductForm((current) =>
              current && current.id === boundId ? { ...current, metadata_base: saved.metadata ?? current.metadata_base } : current
            );
            setProductInitialForm((current) =>
              current && current.id === boundId ? { ...current, metadata_base: saved.metadata ?? current.metadata_base } : current
            );
          }
          setSkuRefreshKey((current) => current + 1);
          setBindingProduct(null);
          setBindingSku(null);
          void loadProducts();
        }}
      />

      <CategoryFormDialog
        categories={categories}
        errors={categoryErrors}
        form={categoryForm}
        isDirty={categoryDirty}
        isSaving={isSaving}
        onClose={requestCloseCategory}
        onSubmit={handleCategorySubmit}
        onUpdate={(form) => {
          setCategoryForm(form);
          if (Object.keys(categoryErrors).length > 0) setCategoryErrors({});
        }}
      />

      <AdminValueAddedServicesDialog open={addonsDialogOpen} onOpenChange={setAddonsDialogOpen} />
      <AlertDialog open={Boolean(confirmAction)} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <AlertDialogContent className={glass.liquidDialog}>
          <AlertDialogHeader>
            <AlertDialogTitle>确认操作</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.type === "delete-product" && "确定删除该商品吗？该操作不可撤销。"}
              {confirmAction?.type === "delete-category" && "确定删除该分类吗？存在子分类或关联商品时会被阻止。"}
              {(confirmAction?.type === "close-product" || confirmAction?.type === "close-category") &&
                "当前内容尚未保存，确定关闭吗？"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmAction} disabled={isSaving}>
              确定
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminPageShell>
  );
}


