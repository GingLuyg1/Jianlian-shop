import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { checkAdminModulePermission, getServerAdminContext } from "@/lib/auth/require-admin";
import {
  findExistingContentHashes,
  getInventoryImportErrorMessage,
  importDigitalInventoryBatch,
  parseInventoryFile,
  type InventoryContentType,
} from "@/lib/inventory/import-service";
import { sanitizeMessage } from "@/lib/monitoring/logger";
import { checkRateLimit, checkRequestSize, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const INVENTORY_STATUSES = new Set(["all", "available", "reserved", "delivered", "disabled", "expired", "invalid"]);
const BATCH_STATUSES = new Set(["all", "processing", "completed", "partial_failed", "failed", "disabled"]);
const CONTENT_TYPES = new Set<InventoryContentType>(["card_key", "redeem_code", "account_password", "plain_text"]);

type UploadFileLike = {
  name?: string;
  size?: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

function isUploadFile(value: FormDataEntryValue | null): value is FormDataEntryValue & UploadFileLike {
  return Boolean(value && typeof value === "object" && "arrayBuffer" in value);
}

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function getSearchParam(request: Request, key: string) {
  return new URL(request.url).searchParams.get(key)?.trim() ?? "";
}

function getInventoryAuditError(error: unknown) {
  const raw = error instanceof Error
    ? error.message
    : error && typeof error === "object"
      ? (["code", "message", "details", "hint"] as const)
          .flatMap((key) => {
            const value = (error as Record<string, unknown>)[key];
            return typeof value === "string" && value.trim() ? [`${key}=${value.trim()}`] : [];
          })
          .join("; ")
      : typeof error === "string"
        ? error
        : "Unknown inventory error";

  return sanitizeMessage(raw)
    .replace(
      /((?:authorization|cookie|password|api[_-]?key|token|secret|credential)\s*[:=]\s*)[^\s;,]+/gi,
      "$1[redacted]",
    )
    .slice(0, 600);
}

function getInventoryStatusError(error: unknown) {
  const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const code = typeof record.code === "string" ? record.code : "";
  const raw = error instanceof Error ? error.message : typeof record.message === "string" ? record.message : "";
  if (raw === "库存不存在，或已交付库存不能禁用") return { message: raw, status: 409 };
  if (/^(?:reserved or delivered inventory cannot be restored|已交付库存不能禁用)$/i.test(raw)) return { message: "已交付或预留库存不能更新", status: 409 };
  if (code === "PGRST116" || /^(?:inventory (?:batch|item) not found|库存不存在)$/i.test(raw)) return { message: "库存不存在", status: 404 };
  if (code === "42501" || /^(?:administrator permission required|无后台访问权限)$/i.test(raw)) return { message: "权限不足，无法更新库存", status: 403 };
  return { message: "库存状态更新失败", status: 500 };
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    await writeAdminAuditLog({
      action: "view_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "denied",
      errorMessage: admin.message,
    });
    return jsonError(admin.message, admin.status);
  }

  const mode = getSearchParam(request, "mode") || "summary";

  try {
    if (mode === "products") {
      const { data, error } = await admin.supabase
        .from("products")
        .select("id,name,slug,delivery_type,status")
        .in("delivery_type", ["automatic", "auto", "card", "account"])
        .order("name", { ascending: true });

      if (error) throw error;
      return NextResponse.json({ data: data ?? [] });
    }

    if (mode === "batches") {
      const search = getSearchParam(request, "search");
      const rawStatus = getSearchParam(request, "status") || "all";
      const status = BATCH_STATUSES.has(rawStatus) ? rawStatus : "all";
      const page = Number(getSearchParam(request, "page") || 1);
      const pageSize = Number(getSearchParam(request, "pageSize") || 20);
      const { data, error } = await admin.supabase.rpc("admin_list_digital_inventory_batches", {
        p_search: search || null,
        p_status: status,
        p_page: Number.isFinite(page) ? page : 1,
        p_page_size: Number.isFinite(pageSize) ? pageSize : 20,
      });

      if (error) throw error;
      return NextResponse.json({ data: data ?? [] });
    }

    if (mode === "items") {
      const productId = getSearchParam(request, "productId");
      const batchNo = getSearchParam(request, "batchNo");
      const rawStatus = getSearchParam(request, "status") || "all";
      const status = INVENTORY_STATUSES.has(rawStatus) ? rawStatus : "all";
      const page = Number(getSearchParam(request, "page") || 1);
      const pageSize = Number(getSearchParam(request, "pageSize") || 20);

      if (!productId) return jsonError("请选择商品后再查看库存明细");

      const { data, error } = await admin.supabase.rpc("admin_list_digital_inventory_items", {
        p_product_id: productId,
        p_batch_no: batchNo || null,
        p_status: status,
        p_page: Number.isFinite(page) ? page : 1,
        p_page_size: Number.isFinite(pageSize) ? pageSize : 20,
      });

      if (error) throw error;
      return NextResponse.json({ data: data ?? [] });
    }

    const search = getSearchParam(request, "search");
    const rawStatus = getSearchParam(request, "status") || "all";
    const status = INVENTORY_STATUSES.has(rawStatus) ? rawStatus : "all";
    const rawPage = Number(getSearchParam(request, "page") || 1);
    const rawPageSize = Number(getSearchParam(request, "pageSize") || 20);
    const page = Number.isFinite(rawPage) ? Math.min(10000, Math.max(1, Math.trunc(rawPage))) : 1;
    const pageSize = Number.isFinite(rawPageSize) ? Math.min(100, Math.max(1, Math.trunc(rawPageSize))) : 20;

    const { data, error } = await admin.supabase.rpc("admin_list_digital_inventory_summary", {
      p_search: search || null,
      p_status: status,
      p_page: page,
      p_page_size: pageSize,
    });

    if (error) throw error;
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    const productIds = Array.from(new Set(rows.map((row) => String(row.product_id ?? "")).filter(Boolean)));
    const batchNos = Array.from(new Set(rows.map((row) => String(row.batch_no ?? "").trim()).filter(Boolean)));
    if (productIds.length > 0) {
      const serviceClient = getSupabaseServiceRoleClient() ?? admin.supabase;
      const [skuRes, batchRes] = await Promise.all([
        serviceClient
          .from("product_skus")
          .select("id,product_id,sku_title,sku_code")
          .in("product_id", productIds),
        batchNos.length > 0
          ? serviceClient
              .from("digital_inventory_batches")
              .select("batch_no,batch_name,sku_id")
              .in("batch_no", batchNos)
          : Promise.resolve({ data: [] as Array<{ batch_no?: string | null; batch_name?: string | null; sku_id?: string | null }> }),
      ]);
      const skuMap = new Map<string, string[]>();
      const skuById = new Map<string, string>();
      for (const sku of (skuRes.data ?? []) as Array<{ id?: string | null; product_id?: string | null; sku_title?: string | null; sku_code?: string | null }>) {
        const pid = String(sku.product_id ?? "");
        const label = String(sku.sku_title || sku.sku_code || "").trim();
        if (sku.id && label) skuById.set(String(sku.id), label);
        if (!pid || !label) continue;
        const list = skuMap.get(pid) ?? [];
        if (!list.includes(label)) list.push(label);
        skuMap.set(pid, list);
      }
      const batchInfoMap = new Map<string, { batch_name: string | null; batch_sku_label: string | null }>();
      for (const batch of (batchRes.data ?? []) as Array<{ batch_no?: string | null; batch_name?: string | null; sku_id?: string | null }>) {
        const bno = String(batch.batch_no ?? "").trim();
        if (!bno) continue;
        batchInfoMap.set(bno, {
          batch_name: batch.batch_name ? String(batch.batch_name) : null,
          batch_sku_label: batch.sku_id ? (skuById.get(String(batch.sku_id)) ?? null) : null,
        });
      }
      return NextResponse.json({
        data: rows.map((row) => {
          const bno = String(row.batch_no ?? "").trim();
          const bInfo = bno ? batchInfoMap.get(bno) : undefined;
          return {
            ...row,
            batch_no: bno || null,
            batch_name: bInfo?.batch_name ?? null,
            batch_sku_label: bInfo?.batch_sku_label ?? null,
            sku_labels: skuMap.get(String(row.product_id ?? "")) ?? [],
          };
        }),
      });
    }
    return NextResponse.json({ data: rows });
  } catch (error) {
    const message = "库存数据加载失败";
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "view_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "failed",
      errorMessage: getInventoryAuditError(error),
    });
    return jsonError(message, 500);
  }
}

export async function POST(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    await writeAdminAuditLog({
      request,
      action: "import_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "denied",
      errorMessage: admin.message,
    });
    return jsonError(admin.message, admin.status);
  }
  const importPermission = checkAdminModulePermission(admin.adminAuthorization, "inventory.write");
  if (!importPermission.ok) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "import_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "denied",
      errorCode: "ADMIN_MODULE_PERMISSION_DENIED",
      errorMessage: importPermission.message,
    });
    return jsonError(importPermission.message, importPermission.status);
  }

  const auditActor = { id: admin.user.id, email: admin.user.email ?? null };
  const sizeError = checkRequestSize(request, 5 * 1024 * 1024);
  if (sizeError) return sizeError;
  const rateLimit = checkRateLimit("inventory_import", getAdminRateLimitKey(admin.user.id, "inventory_import"));
  if (!rateLimit.allowed) return rateLimit.response!;

  try {
    const contentTypeHeader = request.headers.get("content-type") ?? "";
    if (contentTypeHeader.includes("multipart/form-data")) {
      const formData = await request.formData();
      const intent = String(formData.get("intent") ?? "preview");
      const productId = String(formData.get("product_id") ?? "").trim();
      const skuId = String(formData.get("sku_id") ?? "").trim() || null;
      const batchName = String(formData.get("batch_name") ?? "").trim();
      const contentType = String(formData.get("content_type") ?? "card_key") as InventoryContentType;
      const file = formData.get("file");

      if (!productId) return jsonError("请选择要导入库存的商品");
      if (!CONTENT_TYPES.has(contentType)) return jsonError("请选择正确的库存内容类型");
      if (!isUploadFile(file)) return jsonError("请选择 TXT 或 CSV 文件");

      const serviceClient = getSupabaseServiceRoleClient();
      if (!serviceClient) return jsonError("服务端未配置库存导入权限，请检查环境变量", 500);

      const buffer = Buffer.from(await file.arrayBuffer());
      const parsed = parseInventoryFile({
        fileName: file.name || "inventory.txt",
        buffer,
        contentType,
      });
      const existingHashes = await findExistingContentHashes(
        serviceClient as any,
        productId,
        parsed.items.map((item) => item.contentHash),
      );
      const databaseDuplicateRows = parsed.items.filter((item) => existingHashes.has(item.contentHash)).length;
      const preview = {
        ...parsed,
        items: undefined,
        databaseDuplicateRows,
        estimatedImportRows: parsed.items.length - databaseDuplicateRows,
      };

      if (intent !== "import") {
        return NextResponse.json({ preview });
      }

      const result = await importDigitalInventoryBatch({
        serviceClient: serviceClient as any,
        productId,
        skuId,
        batchName,
        contentType,
        sourceFilename: file.name || "inventory.txt",
        parsed,
        createdBy: admin.user.id,
      });

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "import_inventory_batch",
        module: "inventory",
        targetType: "digital_inventory_batch",
        targetId: result.batchId,
        targetLabel: result.batchNo,
        result: result.importStatus === "failed" ? "failed" : "success",
        metadata: {
          productId,
          skuId,
          contentType,
          sourceFilename: file.name,
          importedRows: result.importedRows,
          skippedRows: result.skippedRows,
          failedRows: result.failedRows,
        },
      });

      return NextResponse.json({ result });
    }

    const body = await request.json();
    const productId = String(body.product_id ?? "").trim();
    const skuId = String(body.sku_id ?? "").trim() || null;
    const content = String(body.content ?? "").trim();
    const contentType = String(body.content_type ?? "card_key") as InventoryContentType;

    if (!productId || !content) return jsonError("商品和库存内容不能为空");
    if (!CONTENT_TYPES.has(contentType)) return jsonError("请选择正确的库存内容类型");

    const lines = content.split(/\r\n|\n|\r/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) return jsonError("没有可导入的库存内容");

    const serviceClient = getSupabaseServiceRoleClient();
    if (!serviceClient) return jsonError("服务端未配置库存导入权限，请检查环境变量", 500);

    const parsed = parseInventoryFile({
      fileName: "inventory.txt",
      buffer: Buffer.from(content, "utf8"),
      contentType,
    });
    if (parsed.items.length === 0) return jsonError("没有可导入的库存内容");

    const result = await importDigitalInventoryBatch({
      serviceClient: serviceClient as any,
      productId,
      skuId,
      batchName: typeof body.batch_no === "string" && body.batch_no.trim() ? body.batch_no.trim() : null,
      contentType,
      sourceFilename: "manual-input.txt",
      parsed,
      createdBy: admin.user.id,
    });

    await writeAdminAuditLog({
      request,
      admin: auditActor,
      action: "import_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "success",
      metadata: { productId, skuId, contentType, count: result.importedRows },
    });

    return NextResponse.json({ result });
  } catch (error) {
    const message = getInventoryImportErrorMessage(error, "库存导入失败");
    await writeAdminAuditLog({
      request,
      admin: auditActor,
      action: "import_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "failed",
      errorMessage: message,
    });
    return jsonError(message, 500);
  }
}

export async function PATCH(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    await writeAdminAuditLog({
      request,
      action: "update_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "denied",
      errorMessage: admin.message,
    });
    return jsonError(admin.message, admin.status);
  }
  const updatePermission = checkAdminModulePermission(admin.adminAuthorization, "inventory.write");
  if (!updatePermission.ok) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "update_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "denied",
      errorCode: "ADMIN_MODULE_PERMISSION_DENIED",
      errorMessage: updatePermission.message,
    });
    return jsonError(updatePermission.message, updatePermission.status);
  }

  const auditActor = { id: admin.user.id, email: admin.user.email ?? null };

  try {
    const body = await request.json();
    const action = String(body.action ?? "disable_item");
    const remark = typeof body.remark === "string" ? body.remark.trim() : "";

    if (action === "disable_batch") {
      const batchId = String(body.batch_id ?? "").trim();
      if (!batchId) return jsonError("缺少批次 ID");
      const { data, error } = await admin.supabase.rpc("admin_disable_digital_inventory_batch", {
        p_batch_id: batchId,
        p_reason: remark || null,
      });
      if (error) throw error;
      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "disable_inventory_batch",
        module: "inventory",
        targetType: "digital_inventory_batch",
        targetId: batchId,
        result: "success",
        metadata: { remark },
      });
      return NextResponse.json({ data });
    }

    const inventoryId = String(body.inventory_id ?? "").trim();
    if (!inventoryId) return jsonError("缺少库存 ID");

    if (action === "restore_item") {
      const { data, error } = await admin.supabase.rpc("admin_restore_digital_inventory_item", {
        p_inventory_id: inventoryId,
        p_reason: remark || null,
      });
      if (error) throw error;
      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "restore_inventory_item",
        module: "inventory",
        targetType: "digital_inventory",
        targetId: inventoryId,
        result: "success",
        metadata: { remark },
      });
      return NextResponse.json({ data });
    }

    const { data, error } = await admin.supabase.rpc("admin_disable_digital_inventory", {
      p_inventory_id: inventoryId,
      p_remark: remark || null,
    });

    if (error) throw error;
    await writeAdminAuditLog({
      request,
      admin: auditActor,
      action: "disable_inventory_item",
      module: "inventory",
      targetType: "digital_inventory",
      targetId: inventoryId,
      result: "success",
      metadata: { remark },
    });
    return NextResponse.json({ data });
  } catch (error) {
    const failure = getInventoryStatusError(error);
    await writeAdminAuditLog({
      request,
      admin: auditActor,
      action: "update_inventory",
      module: "inventory",
      targetType: "digital_inventory",
      result: "failed",
      errorMessage: getInventoryAuditError(error),
    });
    return jsonError(failure.message, failure.status);
  }
}
