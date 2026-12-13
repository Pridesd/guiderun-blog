import { NextRequest, NextResponse } from "next/server"
import { revalidatePath, revalidateTag } from "next/cache"

import { createClient } from "@/prismicio"

// Keep each ID filter within Prismic's supported batch size.
const DOCUMENT_BATCH_SIZE = 100

/**
 * This endpoint purges Prismic content from Next.js' cache. It is called when
 * content is published in Prismic.
 */
export async function POST(request: NextRequest) {
  const body: { secret?: string; documents?: string[] } = await request.json()

  if (body.secret !== process.env.PRISMIC_WEBHOOK_SECRET) {
    return NextResponse.json({ message: "Invalid token" }, { status: 401 })
  }

  if (!Array.isArray(body.documents) || body.documents.length === 0) {
    return NextResponse.json({
      message: "No documents to revalidate (Test trigger likely)",
    })
  }

  try {
    revalidatePath("/blog")
    revalidateTag("prismic", { expire: 0 })

    const client = createClient({ fetchOptions: { cache: "no-store" } })
    client.queryLatestContent()

    const documentIds = [...new Set(body.documents)]
    for (
      let start = 0;
      start < documentIds.length;
      start += DOCUMENT_BATCH_SIZE
    ) {
      const batch = documentIds.slice(start, start + DOCUMENT_BATCH_SIZE)
      const documents = await client
        .getAllByIDs(batch, { lang: "*" })
        .catch((error: unknown) => {
          console.warn("Failed to look up Prismic webhook documents", {
            documentIds: batch,
            error,
          })
          return null
        })
      if (!documents) continue

      const documentsById = new Map(documents.map((doc) => [doc.id, doc]))
      for (const id of batch) {
        const doc = documentsById.get(id)
        if (!doc) {
          console.warn("Prismic webhook document was not found", { id })
          continue
        }
        if (doc.type !== "blog_post") continue
        if (!doc.uid) {
          console.warn("Prismic blog post is missing a UID", { id })
          continue
        }

        revalidatePath(`/blog/${doc.uid}`)
      }
    }

    return NextResponse.json({ revalidated: true, now: Date.now() })
  } catch (error) {
    console.error("Failed to revalidate Prismic content", error)
    return NextResponse.json({ message: "Error revalidating" }, { status: 500 })
  }
}
