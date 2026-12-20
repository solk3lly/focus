// Exercise the installed non-interactive WebKitGTK print backend on a local fixture.
#include <webkit2/webkit2.h>
static int status = 1;
static void failed(WebKitPrintOperation *op, GError *error, gpointer data) {
    g_printerr("%s\n", error->message);
    status = 2;
}
static void finished(WebKitPrintOperation *op, gpointer data) {
    if (status == 1) status = 0;
    gtk_main_quit();
}
static gboolean print_ready(gpointer op) {
    webkit_print_operation_print(op);
    return G_SOURCE_REMOVE;
}
static void ready(WebKitWebView *view, WebKitLoadEvent state, gpointer uri) {
    if (state != WEBKIT_LOAD_FINISHED) return;
    WebKitPrintOperation *op = webkit_print_operation_new(view);
    GtkPrintSettings *settings = gtk_print_settings_new();
    gtk_print_settings_set_printer(settings, "Print to File");
    gtk_print_settings_set(settings, GTK_PRINT_SETTINGS_OUTPUT_URI, uri);
    gtk_print_settings_set(settings, GTK_PRINT_SETTINGS_OUTPUT_FILE_FORMAT, "pdf");
    GtkPaperSize *paper = gtk_paper_size_new(GTK_PAPER_NAME_A4);
    GtkPageSetup *page = gtk_page_setup_new();
    gtk_page_setup_set_paper_size(page, paper);
    gtk_print_settings_set_paper_size(settings, paper);
    webkit_print_operation_set_page_setup(op, page);
    webkit_print_operation_set_print_settings(op, settings);
    g_signal_connect(op,"failed",G_CALLBACK(failed),NULL);
    g_signal_connect(op,"finished",G_CALLBACK(finished),NULL);
    g_timeout_add(750, print_ready, op);
}
int main(int argc, char **argv) {
    if (argc != 3 || !g_path_is_absolute(argv[1]) || !g_path_is_absolute(argv[2]) || g_file_test(argv[2],G_FILE_TEST_EXISTS)) return 3;
    gtk_init(NULL,NULL);
    WebKitWebView *view = WEBKIT_WEB_VIEW(webkit_web_view_new());
    webkit_settings_set_hardware_acceleration_policy(webkit_web_view_get_settings(view), WEBKIT_HARDWARE_ACCELERATION_POLICY_NEVER);
    GtkWidget *surface = gtk_offscreen_window_new();
    gtk_widget_set_size_request(surface, 800, 1100);
    gtk_container_add(GTK_CONTAINER(surface), GTK_WIDGET(view));
    gtk_widget_show_all(surface);
    webkit_settings_set_enable_javascript(webkit_web_view_get_settings(view),FALSE);
    g_signal_connect(view,"load-changed",G_CALLBACK(ready),g_filename_to_uri(argv[2],NULL,NULL));
    webkit_web_view_load_uri(view,g_filename_to_uri(argv[1],NULL,NULL));
    gtk_main();
    return status;
}
