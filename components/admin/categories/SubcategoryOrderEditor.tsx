"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  inferSubcategoryRenames,
  mergeSubcategoriesWithDiscovered,
  normalizeSubcategoryKey,
  reorderSubcategories,
  sanitizeSubcategoryList,
  validateSubcategoryName,
} from "@/lib/catalog/subcategory-order.mjs";

type SubcategoryRenamePair = { from: string; to: string };

type SubcategoryOrderEditorProps = {
  value: string[];
  onChange: (next: string[], renames?: SubcategoryRenamePair[]) => void;
  discovered?: string[];
  disabled?: boolean;
  autoSaveHint?: string;
  compact?: boolean;
  deferBulkCommit?: boolean;
};

export function SubcategoryOrderEditor({
  value,
  onChange,
  discovered = [],
  disabled = false,
  autoSaveHint,
  compact = false,
  deferBulkCommit = false,
}: SubcategoryOrderEditorProps) {
  const [newName, setNewName] = useState("");
  const [localError, setLocalError] = useState("");
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkDraft, setBulkDraft] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState("");

  const cleanItems = useMemo(
    () => value.map((item) => item.trim()).filter(Boolean),
    [value]
  );

  const missingDiscovered = useMemo(() => {
    return mergeSubcategoriesWithDiscovered(cleanItems, discovered).added;
  }, [cleanItems, discovered]);

  function commitList(next: string[], renames?: SubcategoryRenamePair[]) {
    setLocalError("");
    onChange(next, renames);
  }

  function handleMove(fromIndex: number, toIndex: number) {
    if (disabled) return;
    if (fromIndex === toIndex) return;
    const next = reorderSubcategories(cleanItems, fromIndex, toIndex);
    commitList(next);
  }

  function handleDelete(index: number) {
    if (disabled) return;
    const next = cleanItems.filter((_, idx) => idx !== index);
    if (editingIndex === index) {
      setEditingIndex(null);
      setEditingDraft("");
    } else if (editingIndex !== null && index < editingIndex) {
      setEditingIndex(editingIndex - 1);
    }
    commitList(next);
  }

  function handleAdd() {
    if (disabled) return;
    const check = validateSubcategoryName(newName);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }
    const key = normalizeSubcategoryKey(check.value);
    if (cleanItems.some((item) => normalizeSubcategoryKey(item) === key)) {
      setLocalError("该子分类目录已存在");
      return;
    }
    commitList([...cleanItems, check.value]);
    setNewName("");
  }

  function startInlineEdit(index: number) {
    if (disabled) return;
    setLocalError("");
    setEditingIndex(index);
    setEditingDraft(cleanItems[index] ?? "");
  }

  function saveInlineEdit(index: number) {
    if (disabled) return;
    const check = validateSubcategoryName(editingDraft);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }
    const key = normalizeSubcategoryKey(check.value);
    const duplicate = cleanItems.some(
      (item, idx) => idx !== index && normalizeSubcategoryKey(item) === key
    );
    if (duplicate) {
      setLocalError("已存在同名子分类目录");
      return;
    }
    const previousName = cleanItems[index] ?? "";
    const next = [...cleanItems];
    next[index] = check.value;
    setEditingIndex(null);
    setEditingDraft("");
    const renames =
      previousName && previousName !== check.value
        ? [{ from: previousName, to: check.value }]
        : undefined;
    commitList(next, renames);
  }

  function handleMergeDiscovered() {
    if (disabled || missingDiscovered.length === 0) return;
    const { merged } = mergeSubcategoriesWithDiscovered(cleanItems, discovered);
    commitList(merged);
  }

  function cancelBulkMode() {
    setBulkMode(false);
    setBulkDraft("");
    setLocalError("");
  }

  function toggleBulkMode() {
    if (disabled) return;
    if (!bulkMode) {
      setBulkDraft(cleanItems.join("\n"));
      setEditingIndex(null);
      setLocalError("");
      setBulkMode(true);
      return;
    }
    const lines = bulkDraft.split(/\r?\n/);
    const { names, errors } = sanitizeSubcategoryList(lines);
    if (errors.length > 0) {
      setLocalError(errors[0]);
      return;
    }
    setBulkMode(false);
    setBulkDraft("");
    const inferredRenames = inferSubcategoryRenames(cleanItems, names);
    commitList(names, inferredRenames.length > 0 ? inferredRenames : undefined);
  }

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-500">
          {autoSaveHint ?? "拖拽左侧手柄或点击 ↑↓ 调整顺序，前台下拉目录将按此顺序展示。"}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {bulkMode && deferBulkCommit ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={cancelBulkMode}
              className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
            >
              取消
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={toggleBulkMode}
            className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900"
          >
            {bulkMode ? (deferBulkCommit ? "应用并保存" : "返回列表排序") : "批量编辑"}
          </Button>
        </div>
      </div>

      {missingDiscovered.length > 0 && !bulkMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>发现商品中未收录的目录：</span>
            {missingDiscovered.map((name) => (
              <span
                key={name}
                className="rounded-full border border-amber-300/80 bg-white px-2 py-0.5 font-medium text-amber-900"
              >
                {name}
              </span>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={handleMergeDiscovered}
            className="h-7 shrink-0 border-amber-300 bg-white px-2.5 text-xs text-amber-900 hover:bg-amber-100"
          >
            一键全部加入
          </Button>
        </div>
      ) : null}

      {bulkMode ? (
        <div className="space-y-1.5">
          <Textarea
            rows={compact ? 4 : 5}
            disabled={disabled}
            value={bulkDraft}
            placeholder={"一行一个子分类名称，例如：\nTG飞机成品号 ｢0–30天｣\nTG飞机成品号 ｢30天+｣"}
            onChange={(event) => {
              const raw = event.target.value;
              setBulkDraft(raw);
              const { names, errors } = sanitizeSubcategoryList(raw.split(/\r?\n/));
              if (errors.length > 0) {
                setLocalError(errors[0]);
              } else {
                setLocalError("");
                if (!deferBulkCommit) {
                  onChange(names);
                }
              }
            }}
          />
          <p className="text-[11px] text-slate-400">
            名称不能包含 |、[ 或 ]；空行与重复项会自动忽略。
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {cleanItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-4 text-center text-xs text-slate-400">
              暂无子分类目录，可在下方添加
            </div>
          ) : (
            <ul className="space-y-1.5">
              {cleanItems.map((name, index) => {
                const isDragging = dragIndex === index;
                const isDragOver = dragOverIndex === index && dragIndex !== null && dragIndex !== index;
                const isEditing = editingIndex === index;
                return (
                  <li
                    key={normalizeSubcategoryKey(name)}
                    draggable={!disabled && !isEditing}
                    onDragStart={(event) => {
                      if (disabled || isEditing) {
                        event.preventDefault();
                        return;
                      }
                      setDragIndex(index);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", String(index));
                    }}
                    onDragOver={(event) => {
                      if (disabled || dragIndex === null) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      if (dragOverIndex !== index) setDragOverIndex(index);
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === index) setDragOverIndex(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const from = dragIndex;
                      setDragIndex(null);
                      setDragOverIndex(null);
                      if (from !== null && from !== index) {
                        handleMove(from, index);
                      }
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 transition-colors ${
                      compact ? "py-1.5" : "py-2"
                    } ${
                      isDragOver
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    } ${isDragging ? "opacity-50" : ""}`}
                  >
                    <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-400 active:cursor-grabbing" />
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-slate-100 px-1 text-[11px] font-semibold tabular-nums text-slate-600">
                      {index + 1}
                    </span>

                    {isEditing ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <Input
                          autoFocus
                          value={editingDraft}
                          disabled={disabled}
                          onChange={(event) => setEditingDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              saveInlineEdit(index);
                            } else if (event.key === "Escape") {
                              setEditingIndex(null);
                              setEditingDraft("");
                              setLocalError("");
                            }
                          }}
                          className="h-7 min-w-0 flex-1 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={disabled}
                          onClick={() => saveInlineEdit(index)}
                          className="h-7 px-2 text-xs"
                        >
                          确定
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => startInlineEdit(index)}
                        title="点击修改目录名称"
                        className="min-w-0 flex-1 truncate text-left text-sm text-slate-800 hover:text-primary"
                      >
                        {name}
                      </button>
                    )}

                    <div className="flex shrink-0 items-center gap-0.5">
                      {!isEditing ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={disabled}
                          onClick={() => startInlineEdit(index)}
                          aria-label={`重命名 ${name}`}
                          title="重命名（同步更新该目录下所有商品）"
                          className="h-7 w-7 text-slate-400 hover:bg-slate-100 hover:text-primary"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={disabled || index === 0}
                        onClick={() => handleMove(index, index - 1)}
                        aria-label={`上移 ${name}`}
                        title="上移"
                        className="h-7 w-7 text-slate-500 hover:text-slate-900"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={disabled || index === cleanItems.length - 1}
                        onClick={() => handleMove(index, index + 1)}
                        aria-label={`下移 ${name}`}
                        title="下移"
                        className="h-7 w-7 text-slate-500 hover:text-slate-900"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={disabled}
                        onClick={() => handleDelete(index)}
                        aria-label={`删除 ${name}`}
                        title="删除"
                        className="h-7 w-7 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Input
              value={newName}
              disabled={disabled}
              placeholder="输入新子分类目录名称，例如：TG飞机成品号 ｢0–30天｣"
              onChange={(event) => {
                setNewName(event.target.value);
                if (localError) setLocalError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleAdd();
                }
              }}
              className={compact ? "h-8 text-xs" : "h-9 text-sm"}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={handleAdd}
              className={compact ? "h-8 shrink-0 px-2.5 text-xs" : "h-9 shrink-0 px-3 text-xs"}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              添加目录
            </Button>
          </div>
        </div>
      )}

      {localError ? (
        <p className="text-xs font-medium text-red-600">{localError}</p>
      ) : null}
    </div>
  );
}
