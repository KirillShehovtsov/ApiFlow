BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[TestScript] ADD
    [iterations] INT NOT NULL CONSTRAINT [TestScript_iterations_df] DEFAULT 1,
    [intervalMs] INT NOT NULL CONSTRAINT [TestScript_intervalMs_df] DEFAULT 0,
    [stopOnFailure] BIT NOT NULL CONSTRAINT [TestScript_stopOnFailure_df] DEFAULT 1;

ALTER TABLE [dbo].[TestRun] ADD [summaryData] NVARCHAR(max) NULL;

ALTER TABLE [dbo].[TestResult] ADD
    [iteration] INT NOT NULL CONSTRAINT [TestResult_iteration_df] DEFAULT 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
