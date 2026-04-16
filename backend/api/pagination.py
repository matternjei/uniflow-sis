from rest_framework.pagination import PageNumberPagination


class FlexiblePageNumberPagination(PageNumberPagination):
    """PageNumberPagination that honours a ?page_size query parameter."""
    page_size_query_param = 'page_size'
    max_page_size = 2000
