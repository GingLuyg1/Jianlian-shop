"use client";

import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import type { ProductStatus } from "@/lib/supabase/admin-catalog";
import { cn } from "@/lib/utils";
import type {
  AdminCatalogDeliveryFilter,
  AdminCatalogFulfillmentHealth,
  AdminCatalogInventoryVerification,
  AdminCatalogProductType,
  AdminCatalogSkuStatus,
  AdminCatalogStockLevel,
  AdminCatalogSupplierBinding,
  AdminCatalogSupplierStock,
} from "@/lib/products/admin-catalog-operations.mjs";
import {
  EXTENDED_DELIVERY_OPTIONS,
  productStatusLabel,
} from "@/components/admin/products/admin-products-helpers";
import { NativeSelect } from "@/components/admin/products/AdminProductDialogs";
import type { AdminProductsState } from "@/hooks/admin/useAdminProducts";

export function AdminProductFilterBar({ state }: { state: AdminProductsState }) {
  const {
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
    setSortBy,
    setProductPage,
    enabledRoots,
    filterSecondaries,
  } = state;

  return (
    <>
      <div className={cn(glass.filters, glass.filterBar, glass.liquidFilterDock, "w-full shrink-0 px-3 py-2.5")}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            className="pl-9 pr-7"
            aria-label="搜索标题或网址标识(Slug)"
            placeholder="搜索标题或网址标识(Slug)"
            value={productSearch}
            onChange={(event) => {
              setProductSearch(event.target.value);
              setProductPage(1);
            }}
          />
          {productSearch ? (
            <button
              type="button"
              aria-label="清除搜索关键词"
              onClick={() => {
                setProductSearch("");
                setProductPage(1);
              }}
              className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        <NativeSelect
          value={primaryFilter}
          onChange={(value) => {
            setPrimaryFilter(value);
            setSecondaryFilter("all");
            setSortBy(value === "all" ? "updated_at" : "sort_order");
            setProductPage(1);
          }}
        >
          <option value="all">全部一级分类</option>
          {enabledRoots.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          value={secondaryFilter}
          disabled={primaryFilter === "all"}
          onChange={(value) => {
            setSecondaryFilter(value);
            setSortBy(primaryFilter !== "all" || value !== "all" ? "sort_order" : "updated_at");
            setProductPage(1);
          }}
        >
          <option value="all">全部二级分类</option>
          {filterSecondaries.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          value={productTypeFilter}
          onChange={(value) => {
            setProductTypeFilter(value as AdminCatalogProductType);
            setProductPage(1);
          }}
        >
          <option value="all">全部商品类型</option>
          <option value="single_product">普通商品</option>
          <option value="multi_sku">多商品规格商品</option>
        </NativeSelect>
        <NativeSelect
          value={productStatusFilter}
          onChange={(value) => {
            setProductStatusFilter(value as ProductStatus | "all" | "active_or_sold_out");
            setProductPage(1);
          }}
        >
          <option value="all">全部状态</option>
          <option value="active_or_sold_out">仅在售/售罄（隐藏下架与草稿）</option>
          {Object.entries(productStatusLabel).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          value={deliveryFilter}
          onChange={(value) => {
            setDeliveryFilter(value as AdminCatalogDeliveryFilter);
            setProductPage(1);
          }}
        >
          <option value="all">全部交付方式</option>
          {EXTENDED_DELIVERY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </NativeSelect>

        <NativeSelect
          value={stockFilter}
          onChange={(value) => {
            setStockFilter(value as AdminCatalogStockLevel);
            setProductPage(1);
          }}
        >
          <option value="all">全部库存水平</option>
          <option value="zero_stock">零库存</option>
          <option value="low_stock">低库存（1–5）</option>
          <option value="in_stock">有库存</option>
        </NativeSelect>
      </div>

      <div
        id="product-advanced-filters"
        hidden={!moreFiltersOpen}
        className={cn(glass.advanced, glass.filters, "shrink-0 px-3 py-2")}
      >
        <div className={glass.advancedFields}>
          <NativeSelect
            value={skuStatusFilter}
            onChange={(value) => {
              setSkuStatusFilter(value as AdminCatalogSkuStatus);
              setProductPage(1);
            }}
          >
            <option value="any">全部商品规格状态</option>
            <option value="has_active_sku">存在在售商品规格</option>
            <option value="all_draft">商品规格全为草稿</option>
            <option value="has_sold_out_sku">存在售罄商品规格</option>
            <option value="no_active_sku">无在售商品规格</option>
          </NativeSelect>
          <NativeSelect
            value={supplierBindingFilter}
            onChange={(value) => {
              setSupplierBindingFilter(value as AdminCatalogSupplierBinding);
              setProductPage(1);
            }}
          >
            <option value="all">全部供应商绑定</option>
            <option value="supplier_bound">供应商已完整绑定</option>
            <option value="supplier_unbound">存在未绑定商品规格/商品</option>
          </NativeSelect>
          <NativeSelect
            value={supplierStockFilter}
            onChange={(value) => {
              setSupplierStockFilter(value as AdminCatalogSupplierStock);
              setProductPage(1);
            }}
          >
            <option value="all">全部供应商库存状态</option>
            <option value="unknown">未同步 / 未知</option>
            <option value="fresh">同步正常</option>
            <option value="stale">库存陈旧</option>
            <option value="error">同步错误</option>
          </NativeSelect>
          <NativeSelect
            value={inventoryVerificationFilter}
            onChange={(value) => {
              setInventoryVerificationFilter(value as AdminCatalogInventoryVerification);
              setProductPage(1);
            }}
          >
            <option value="all">全部库存验证状态</option>
            <option value="requires_verification">待验证</option>
            <option value="no_verification_flag">无待验证标记</option>
          </NativeSelect>
          <NativeSelect
            value={fulfillmentHealthFilter}
            onChange={(value) => {
              setFulfillmentHealthFilter(value as AdminCatalogFulfillmentHealth);
              setProductPage(1);
            }}
          >
            <option value="all">全部履约健康</option>
            <option value="ready">可以销售</option>
            <option value="blocked">暂不可销售</option>
            <option value="attention">需要注意</option>
            <option value="no_source">没有供货来源</option>
          </NativeSelect>
        </div>
        <p className="mt-2 text-xs text-slate-500">未绑定供应商不等于无法履约；商品仍可能使用商品规格级本地数字库存。</p>
      </div>
    </>
  );
}
