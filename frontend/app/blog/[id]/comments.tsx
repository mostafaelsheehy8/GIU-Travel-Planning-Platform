"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { ReportButton } from "@/components/blog/report-button";
import { FieldError } from "@/components/forms/field-error";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { Role, type Page } from "@/lib/api/types";
import { LIMITS, type BlogComment } from "@/lib/blog/types";
import { formatDateTime } from "@/lib/format";

/** BLG-05: comments, oldest first, 500 characters, 10 per page. */
export function Comments({ postId }: { postId: string }) {
  const { user } = useAuth();
  const requireAuth = useRequireAuth();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<BlogComment> | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [toDelete, setToDelete] = useState<BlogComment | null>(null);

  const load = useCallback(async (p: number) => {
    setError("");
    try {
      setData(await apiFetch<Page<BlogComment>>(`/api/posts/${postId}/comments?page=${p}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [postId]);
  useEffect(() => { void load(page); }, [load, page]);

  async function run(action: () => Promise<unknown>, done: string) {
    setPending(true);
    setFieldErrors({});
    try {
      await action();
      toast.success(done);
      await load(page);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.details.length) setFieldErrors(err.fieldErrors);
      else toast.error(errorMessage(err));
      return false;
    } finally {
      setPending(false);
    }
  }

  const add = () => requireAuth(async () => {
    if (await run(() => apiFetch(`/api/posts/${postId}/comments`, { method: "POST", json: { content: text.trim() } }), "Comment posted.")) setText("");
  });
  const save = async (id: string) => {
    if (await run(() => apiFetch(`/api/comments/${id}`, { method: "PATCH", json: { content: editText.trim() } }), "Comment updated.")) setEditing(null);
  };
  const remove = async (c: BlogComment) => {
    const admin = user?.role === Role.ADMIN && c.author.id !== user.id;
    await run(() => apiFetch(admin ? `/api/admin/content/comment/${c.id}` : `/api/comments/${c.id}`, { method: "DELETE" }), "Comment deleted.");
    setToDelete(null);
  };
  const hide = (c: BlogComment) => run(() => apiFetch(`/api/admin/content/comment/${c.id}/hide`, { method: "PATCH" }), "Comment hidden.");

  const canComment = user?.role === Role.USER;
  return (
    <section aria-labelledby="comments-heading" className="grid gap-3">
      <h2 id="comments-heading" className="text-xl font-semibold">Comments{data ? ` (${data.total})` : ""}</h2>

      {canComment ? (
        <div className="grid gap-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={LIMITS.comment} rows={3} placeholder="Share your thoughts" aria-label="Your comment" aria-describedby="comment-error" />
          <FieldError id="comment-error" messages={fieldErrors.content} />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{text.length}/{LIMITS.comment}</span>
            <Button disabled={pending || !text.trim()} onClick={add}>{pending ? "Posting…" : "Post comment"}</Button>
          </div>
        </div>
      ) : !user ? (
        <p className="text-sm text-muted-foreground">
          <Link href={`/login?next=${encodeURIComponent(`/blog/${postId}`)}`} className="underline">Log in</Link> to comment, like or report.
        </p>
      ) : null}

      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error} <button className="underline" onClick={() => load(page)}>Try again</button>
        </p>
      )}
      {!data && !error && <div className="grid gap-2" aria-busy="true"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>}
      {data && data.data.length === 0 && <p className="rounded-xl border py-8 text-center text-sm text-muted-foreground">No comments yet. Start the conversation!</p>}

      {data?.data.map((c) => {
        const mine = !!user && c.author.id === user.id;
        const admin = user?.role === Role.ADMIN;
        return (
          <div key={c.id} className="grid gap-1 rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">
              {c.author.id ? <Link href={`/authors/${c.author.id}`} className="font-medium hover:underline">{c.author.name}</Link> : c.author.name}
              {" · "}{formatDateTime(c.createdAt)}{c.updatedAt !== c.createdAt && " · edited"}{c.hidden && " · hidden from the public"}
            </p>
            {editing === c.id ? (
              <div className="grid gap-2">
                <Textarea value={editText} onChange={(e) => setEditText(e.target.value)} maxLength={LIMITS.comment} rows={3} aria-label="Edit comment" />
                <FieldError id="edit-error" messages={fieldErrors.content} />
                <div className="flex gap-2">
                  <Button size="sm" disabled={pending || !editText.trim()} onClick={() => save(c.id)}>Save</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </div>
            ) : <p className="whitespace-pre-wrap text-sm">{c.content}</p>}
            <div className="flex flex-wrap gap-1">
              {mine && editing !== c.id && <Button size="sm" variant="ghost" onClick={() => { setEditing(c.id); setEditText(c.content); }}>Edit</Button>}
              {(mine || admin) && <Button size="sm" variant="ghost" onClick={() => setToDelete(c)}>Delete</Button>}
              {admin && !c.hidden && <Button size="sm" variant="ghost" onClick={() => hide(c)}>Hide</Button>}
              {!mine && (!user || user.role === Role.USER) && <ReportButton type="comment" id={c.id} />}
            </div>
          </div>
        );
      })}

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-sm text-muted-foreground">Page {data.page} of {data.totalPages}</span>
          <Button size="sm" variant="outline" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove(toDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
