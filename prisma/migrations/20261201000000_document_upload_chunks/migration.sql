CREATE TABLE "DocumentUpload" (
  "id" UUID NOT NULL,
  "userId" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "nextIndex" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentUpload_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocumentUploadChunk" (
  "uploadId" UUID NOT NULL,
  "index" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  CONSTRAINT "DocumentUploadChunk_pkey" PRIMARY KEY ("uploadId", "index"),
  CONSTRAINT "DocumentUploadChunk_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "DocumentUpload"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "DocumentUpload_createdAt_idx" ON "DocumentUpload"("createdAt");
