BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[CollectionRun] (
    [id] INT NOT NULL IDENTITY(1,1),
    [collectionId] INT NOT NULL,
    [status] NVARCHAR(1000) NOT NULL,
    [reportData] NVARCHAR(max) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CollectionRun_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CollectionRun_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CollectionRun_collectionId_idx] ON [dbo].[CollectionRun]([collectionId]);

-- AddForeignKey
ALTER TABLE [dbo].[CollectionRun] ADD CONSTRAINT [CollectionRun_collectionId_fkey] FOREIGN KEY ([collectionId]) REFERENCES [dbo].[Collection]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
